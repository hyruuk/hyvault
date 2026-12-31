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
import { fail, json, type Ctx, type Env } from '../../functions/lib/http';
import { snapshotFromFiles } from '../../functions/lib/snapshot';
import { gunzip, parseTar, stripTop } from '../../functions/lib/tar';
import { namesOf, type Names } from './names';
import { about, type Shell } from './shell';

type Handler = (ctx: Ctx) => Response | Promise<Response>;
const routes: Record<string, { onRequestGet?: Handler; onRequestPost?: Handler }> = { alerts, changes, commit, create, refuse, undo, write };
type File = { path: string; data: Uint8Array };

export class Alone {
  private read?: { sha: string; files: Promise<File[]> };
  /** How many requests did not reach GitHub. */
  private lost = 0;
  readonly gh: GitHub;

  constructor(private shell: Shell, private real: typeof fetch) {
    this.gh = new GitHub('kept by the app', this.repo, this.send);
  }

  get repo() { return about(this.shell).repo; }
  get ref() { return about(this.shell).ref; }

  /** A request of functions/lib/github.ts, through the app. */
  private send = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const { pathname, search } = new URL(String(input));
    const method = init.method ?? 'GET';
    const to = method === 'GET' ? `/github${pathname}${search}` : `/github/held/${this.shell.hold(method, pathname + search, String(init.body ?? ''))}`;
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
      files.catch(() => { if (this.read?.files === files) this.read = undefined; });
      this.read = { sha, files };
    }
    return this.read.files;
  }

  /** Who is who in this vault, from the copy kept here when there is one. */
  async names(): Promise<Names> {
    return namesOf(await this.files(about(this.shell).sha || await this.gh.resolveRef(this.ref)));
  }

  /** The copy kept here at once, then what GitHub has when the page asks for it. */
  private async snapshot(fresh: boolean): Promise<Response> {
    const { repo, ref, sha: kept } = about(this.shell);
    const saved = !fresh && kept !== '';
    const sha = saved ? kept : await this.gh.resolveRef(ref);
    return json({ ...await snapshotFromFiles(await this.files(sha), { repo, ref, sha }), ...(saved ? { saved } : {}) });
  }

  private async handle(url: URL, init: RequestInit): Promise<Response> {
    const name = url.pathname.slice('/api/'.length);
    if (name === 'snapshot') return this.snapshot(url.searchParams.get('fresh') === '1');
    const handler = init.method === 'POST' ? routes[name]?.onRequestPost : routes[name]?.onRequestGet;
    if (!handler) return json({ error: 'not_found' }, 404);
    const { agent, timezone } = await this.names();
    const env: Env = { GITHUB_TOKEN: 'kept by the app', VAULT_REPO: this.repo, VAULT_REF: this.ref, HYVAULT_TIMEZONE: timezone, ...(agent ? { HYVAULT_AGENT: agent } : {}) };
    const res = await handler({ env, request: new Request(url, { method: init.method, headers: init.headers, body: init.body }) });
    if (init.method === 'POST' && res.ok) this.shell.changed();
    return res;
  }

  /** A `fetch` for the page: its own calls, and those of the handlers. */
  fetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'https://app.invalid');
    if (url.origin === 'https://api.github.com') return this.send(url, init);
    if (!url.pathname.startsWith('/api/')) return this.real(input, init);
    const before = this.lost;
    const res = await this.handle(url, init).catch(fail);
    if (res.status >= 500 && this.lost > before) throw new TypeError('offline');
    return res.status === 502 ? refused(res) : res;
  };
}

/** GitHub no longer accepts the key: say what to do. */
async function refused(res: Response): Promise<Response> {
  const { error } = await res.clone().json() as { error?: string };
  if (error !== 'github_401' && error !== 'github_403') return res;
  return fail(new HttpError(502, error, 'GitHub refused the key of this app. It may have expired: give a new one in the app settings.'));
}
