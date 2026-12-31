// The dashboard's server inside the app: the handlers of functions/, with
// GitHub reached through the app, which adds the key. See shell.ts.

import * as alerts from '../../functions/api/alerts';
import * as changes from '../../functions/api/changes';
import * as commit from '../../functions/api/commit';
import * as create from '../../functions/api/create';
import * as refuse from '../../functions/api/refuse';
import * as undo from '../../functions/api/undo';
import * as write from '../../functions/api/write';
import { GitHub, HttpError } from '../../functions/lib/github';
import { appMessage, fail, json, type Ctx, type Env } from '../../functions/lib/http';
import { snapshotFromFiles } from '../../functions/lib/snapshot';
import { gunzip, parseTar, stripTop } from '../../functions/lib/tar';
import { serializeFile } from '../../shared/frontmatter';
import type { CreateRequest, WriteResponse } from '../../shared/types';
import { namesOf, type Names } from './names';
import { about, type Shell } from './shell';
import { Waiting } from './waiting';

const REASONS: Record<string, string> = {
  github_401: 'GitHub no longer accepts the key of this app. It may have expired: give a new one in the app settings.',
  github_403: 'GitHub refused. The key may lack “Contents: Read and write”, or GitHub received too many requests: try again in a few minutes.',
  github_404: 'The key of this app does not open this repository, or the repository changed name. See the connection in the app settings.',
  github_409: 'This repository is empty. Set up your vault in it first, on a computer.',
  github_422: 'The main branch of this repository changed name. Connect again in the app settings.',
  archive_unavailable: 'The vault did not download. Try again. If it holds large files, over 64 MB in all, the app cannot open it.',
};

type Handler = (ctx: Ctx) => Response | Promise<Response>;
const routes: Record<string, { onRequestGet?: Handler; onRequestPost?: Handler }> = { alerts, changes, commit, create, refuse, undo, write };
type File = { path: string; data: Uint8Array };

export class Alone {
  private read?: { sha: string; files: Promise<File[]> };
  /** How many requests did not reach GitHub. */
  lost = 0;
  /** To read. A change goes through `writer`, which also tells the assistant. */
  readonly gh: GitHub;
  private waiting: Waiting;

  constructor(private shell: Shell, private real: typeof fetch) {
    this.gh = new GitHub('kept by the app', this.repo, this.send);
    this.waiting = new Waiting(this.repo);
  }

  get repo() { return about(this.shell).repo; }
  get ref() { return about(this.shell).ref; }

  /** A request of functions/lib/github.ts, through the app. */
  private send = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const { pathname, search } = new URL(String(input));
    const method = init.method ?? 'GET';
    const to = `/github/${this.shell.hold(method, pathname + search, String(init.body ?? ''))}`;
    let res: Response | undefined;
    try {
      res = await this.real(to, { headers: { Accept: new Headers(init.headers).get('Accept') ?? '*/*' }, cache: 'no-store' });
    } catch { /* as if offline */ }
    if (res && !res.headers.has('X-Offline')) return res;
    this.lost++;
    throw new TypeError('offline');
  };

  /** Unpacked once for each commit. */
  files(sha: string): Promise<File[]> {
    if (this.read?.sha !== sha) {
      const files = this.gh.tarball(sha).then(gunzip).then((tar) =>
        parseTar(tar).entries.filter((e) => e.kind === '0').map((e) => ({ path: stripTop(e.path), data: e.data })));
      files.catch((err) => {
        if (this.read?.files === files) this.read = undefined;
        if (!(err instanceof HttpError)) this.shell.forget(); // damaged, not missing
      });
      this.read = { sha, files };
    }
    return this.read.files;
  }

  /** Who is who in this vault, from the copy kept here when there is one. */
  async names(): Promise<Names> {
    const kept = about(this.shell).sha;
    const files = kept ? await this.files(kept).catch(() => undefined) : undefined;
    return namesOf(files ?? await this.files(await this.gh.resolveRef(this.ref)));
  }

  private agent({ agent, timezone }: Names) { return agent ? { recipient: agent, timeZone: timezone } : undefined; }

  async writer(): Promise<GitHub> {
    return new GitHub('kept by the app', this.repo, this.send, this.agent(await this.names()));
  }

  /** The copy kept here at once, then what GitHub has when the page asks for it. */
  private async snapshot(fresh: boolean): Promise<Response> {
    const { repo, ref, sha: kept } = about(this.shell);
    const saved = !fresh && kept !== '';
    if (!saved && await this.sendWaiting()) this.shell.changed();
    const sha = saved ? kept : await this.gh.resolveRef(ref);
    const snap = await snapshotFromFiles(await this.files(sha), { repo, ref, sha });
    const there = new Set(snap.items.map((i) => i.path));
    snap.items.push(...(await this.waiting.items()).filter((i) => !there.has(i.path)));
    return json({ ...snap, ...(saved ? { saved } : {}) });
  }

  /** What was captured offline. A failure never hides the vault: it is tried again at the next refresh. */
  async sendWaiting(): Promise<boolean> {
    if (!this.waiting.list().length) return false;
    try {
      await this.waiting.send(await this.writer(), this.ref);
      return true;
    } catch { return false; }
  }

  /** A capture or a message that did not leave stays here, as if it were saved. */
  private async keep(body: BodyInit | null | undefined): Promise<Response | undefined> {
    const { path, fm, body: text, message } = JSON.parse(String(body)) as CreateRequest;
    if (!/^(inbox|handoff)\/[^/]+\.md$/.test(path)) return undefined;
    this.waiting.add({ path, text: serializeFile(fm, text ?? ''), message: appMessage(message) });
    const [item] = (await this.waiting.items()).slice(-1);
    return json({ commit: '', files: [{ path, sha: item.sha, fm: item.fm, body: item.body }] } satisfies WriteResponse, 201);
  }

  private async handle(url: URL, init: RequestInit): Promise<Response> {
    const name = url.pathname.slice('/api/'.length);
    if (name === 'snapshot') return this.snapshot(url.searchParams.get('fresh') === '1');
    const handler = init.method === 'POST' ? routes[name]?.onRequestPost : routes[name]?.onRequestGet;
    if (!handler) return json({ error: 'not_found' }, 404);
    // What waits goes first, so that it can be filed or answered.
    if (init.method === 'POST' && await this.sendWaiting()) this.shell.changed();
    const { agent, timezone } = await this.names();
    const env: Env = { GITHUB_TOKEN: 'kept by the app', VAULT_REPO: this.repo, VAULT_REF: this.ref, HYVAULT_TIMEZONE: timezone, ...(agent ? { HYVAULT_AGENT: agent } : {}) };
    const res = await handler({ env, request: new Request(url, { method: init.method, headers: init.headers, body: init.body }) });
    if (init.method === 'POST' && res.ok) this.shell.changed();
    return res;
  }

  /** What to tell the owner when GitHub does not give the vault, when there is something to tell. */
  explain(err: unknown, before = 0): string | undefined {
    if (this.lost > before) return 'GitHub did not answer. Check your connection.';
    const code = (err as { code?: string; error?: string }).code ?? (err as { error?: string }).error;
    return code && REASONS[code];
  }

  /** A `fetch` for the page: its own calls, and those of the handlers. */
  fetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'https://app.invalid');
    if (url.origin === 'https://api.github.com') return this.send(url, init);
    if (!url.pathname.startsWith('/api/')) return this.real(input, init);
    const before = this.lost;
    const res = await this.handle(url, init).catch(fail);
    if (res.status >= 500 && this.lost > before) {
      const kept = url.pathname === '/api/create' && await this.keep(init.body);
      if (kept) return kept;
      throw new TypeError('offline');
    }
    if (res.ok) return res;
    const told = await res.clone().json() as { error: string };
    const message = this.explain(told, this.lost);
    return message ? json({ ...told, message }, res.status) : res;
  };
}
