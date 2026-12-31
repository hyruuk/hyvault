// The dashboard's server inside the app: the handlers of functions/, with
// GitHub reached through the app, which adds the key. See shell.ts.

import * as alerts from '../../functions/api/alerts';
import * as changes from '../../functions/api/changes';
import * as commit from '../../functions/api/commit';
import * as create from '../../functions/api/create';
import * as picture from '../../functions/api/picture';
import * as refuse from '../../functions/api/refuse';
import * as undo from '../../functions/api/undo';
import * as write from '../../functions/api/write';
import { fromBase64, fromUtf8, gitBlobSha, utf8 } from '../../functions/lib/bytes';
import { GitHub, HttpError, type Made, prepare, type RepoFile } from '../../functions/lib/github';
import { fail, json, type Ctx, type Env } from '../../functions/lib/http';
import { snapshotFromFiles } from '../../functions/lib/snapshot';
import { gunzip, parseTar, stripTop } from '../../functions/lib/tar';
import type { Change, WriteResponse } from '../../shared/types';
import { namesOf, type Names } from './names';
import { PhonePictures, type Pictures } from './pictures';
import { about, type Shell } from './shell';
import { type Tried, Waiting } from './waiting';

const REASONS: Record<string, string> = {
  github_401: 'GitHub no longer accepts the key of this app. It may have expired: give a new one in the app settings.',
  github_403: 'GitHub refused. The key may lack “Contents: Read and write”, or GitHub received too many requests: try again in a few minutes.',
  github_404: 'The key of this app does not open this repository, or the repository changed name. See the connection in the app settings.',
  github_409: 'This repository is empty. Set up your vault in it first, on a computer.',
  github_422: 'The main branch of this repository changed name. Connect again in the app settings.',
  archive_unavailable: 'The vault did not download. Try again. If it holds large files, over 64 MB in all, the app cannot open it.',
};

type Handler = (ctx: Ctx) => Response | Promise<Response>;
const routes: Record<string, { onRequestGet?: Handler; onRequestPost?: Handler }> = { alerts, changes, commit, create, picture, refuse, undo, write };
/** What can be done without a connection. */
const OFFLINE = new Set(['commit', 'create', 'picture', 'write']);
type File = { path: string; data: Uint8Array };

type Asked = { path?: string; sha?: string; changes?: Asked[] };
/** The files that a request changes. */
const inside = (asked: Asked) => [asked, ...(Array.isArray(asked?.changes) ? asked.changes : [])].filter((c) => typeof c?.path === 'string');


/** The vault as it is on this phone, changes that wait included. What is written here waits too. `made`: the commit that may hold it already. */
class Kept extends GitHub {
  constructor(private alone: Alone, private files: File[], private made?: Tried) { super('', alone.repo); }

  private text(path: string) {
    const file = this.files.find((f) => f.path === path);
    return this.alone.waiting.over(path, file && fromUtf8(file.data));
  }

  override async getFile(path: string): Promise<RepoFile | null> {
    const text = this.text(path);
    return text === undefined ? null : { path, text, sha: await gitBlobSha(text) };
  }

  override async blob(sha: string): Promise<string | null> {
    const waiting = await this.alone.waiting.known(sha);
    if (waiting !== undefined) return waiting;
    for (const { path, data } of this.files) if (path.endsWith('.md') && await gitBlobSha(data) === sha) return fromUtf8(data);
    return null;
  }

  override async putFile(path: string, text: string, message: string, _branch: string, sha?: string) {
    const { files } = await this.commitChanges([{ path, content: text, sha }], message);
    return { commit: '', sha: files[0].sha! };
  }

  override async commitChanges(changes: Change[], message: string) {
    const { texts, files, merged } = await prepare(changes, (path) => this.getFile(path), (sha) => this.blob(sha));
    const photos = changes.flatMap(({ path, picture }) => (picture === undefined ? [] : [{ path, bytes: fromBase64(picture) }]));
    for (const { path, bytes } of photos) await this.alone.pictures.put(path, bytes, true);
    const named = (path: string) => this.files.map((f) => f.path).filter((p) => p !== path && p.endsWith(path.slice(path.lastIndexOf('/'))));
    this.alone.waiting.add(message, [
      ...photos.map(({ path }) => ({ path, picture: true as const })),
      ...texts.map((t) => { const others = named(t.path); return others.length ? { ...t, others } : t; }),
    ], this.made);
    return { commit: '', files, ...(merged.length ? { merged } : {}) };
  }
}

/** GitHub, and the texts that only this phone had. Says which commit it made, in case the answer is lost. */
class Reached extends GitHub {
  constructor(private alone: Alone, ...rest: ConstructorParameters<typeof GitHub>) { super(...rest); }
  override async blob(sha: string) { return await this.alone.waiting.known(sha) ?? super.blob(sha); }

  override async putFile(path: string, text: string, message: string, branch: string, sha?: string) {
    const { commit, files } = await this.commitChanges([{ path, content: text, sha }], message, branch);
    return { commit, sha: files[0].sha! };
  }

  override async commitChanges(changes: Change[], message: string, branch: string, merge = false, made?: (commit: Made) => void) {
    const out = await super.commitChanges(changes, message, branch, merge, (commit) => { made?.(commit); this.alone.made = commit; });
    // A photo taken here opens here, with or without a connection.
    if (!made) for (const { path, picture } of changes)
      if (picture !== undefined) await this.alone.pictures.put(path, fromBase64(picture), false).catch(() => undefined);
    return out;
  }
}

export class Alone {
  private read?: { sha: string; files: Promise<File[]> };
  /** How many requests did not reach GitHub. */
  lost = 0;
  /** One of them may have changed the vault all the same. */
  private unsure = false;
  /** The last commit made here. */
  made?: Made;
  /** To read. A change goes through `writer`, which also tells the assistant. */
  readonly gh: GitHub;
  readonly waiting: Waiting;
  readonly pictures: Pictures;

  constructor(private shell: Shell, private real: typeof fetch, pictures?: Pictures) {
    this.gh = new GitHub('kept by the app', this.repo, this.send);
    this.pictures = pictures ?? new PhonePictures(this.repo);
    this.waiting = new Waiting(shell, this.repo, this.pictures);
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
    if (method === 'PATCH' || method === 'PUT') this.unsure = true;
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
    return new Reached(this, 'kept by the app', this.repo, this.send, this.agent(await this.names()));
  }

  /** The copy kept here at once, then what GitHub has when the page asks for it. */
  private async snapshot(fresh: boolean): Promise<Response> {
    const { repo, ref, sha: kept } = about(this.shell);
    const saved = !fresh && kept !== '';
    if (!saved && await this.sendWaiting()) this.shell.changed();
    const saves = this.waiting.saves();
    const sha = saved ? kept : await this.gh.resolveRef(ref);
    const files = new Map((await this.files(sha)).map((f) => [f.path, f]));
    if (!saved) this.waiting.reached(sha, saves);
    await this.waiting.settle([...files.keys()], (path) => { const file = files.get(path); return file && fromUtf8(file.data); });
    for (const path of this.waiting.paths()) {
      const file = files.get(path), text = this.waiting.over(path, file && fromUtf8(file.data));
      if (text === undefined) files.delete(path);
      else files.set(path, { path, data: utf8(text) });
    }
    const snap = await snapshotFromFiles([...files.values()], { repo, ref, sha });
    const waiting = this.waiting.left, merged = saved ? [] : this.waiting.told();
    const stuck = waiting && this.waiting.stuck ? this.explain(this.waiting.stuck, this.lost) ?? this.waiting.stuck.message : undefined;
    return json({ ...snap, ...(saved ? { saved } : {}), ...(waiting ? { waiting } : {}), ...(stuck ? { stuck } : {}), ...(merged.length ? { merged } : {}) });
  }

  /** Something that may download a newer copy: what it has is no longer shown from here. */
  async newer<T>(job: () => Promise<T>): Promise<T> {
    const saves = this.waiting.saves(), out = await job();
    this.waiting.reached(about(this.shell).sha, saves);
    return out;
  }

  private lastMade(): Made | undefined { return this.made; }

  /** What was written offline. A failure never hides the vault: it is tried again at the next refresh. */
  async sendWaiting(): Promise<boolean> {
    if (!this.waiting.left) return false;
    const send = async () => {
      try { return await this.waiting.send(await this.writer(), this.ref, about(this.shell).sha); } catch { return false; }
    };
    // The widget's page may do the same meanwhile.
    const locks = globalThis.navigator?.locks;
    return locks ? await locks.request('hyvault.waiting', send) : send();
  }

  /** Photos opened before are kept: the archive leaves them out. */
  private async picture(url: URL, ask: () => Promise<Response>): Promise<Response> {
    const path = url.searchParams.get('path') ?? '';
    const kept = await this.pictures.get(path).catch(() => undefined);
    if (kept) return new Response(kept as BodyInit);
    const res = await ask();
    if (!res.ok) return res;
    const bytes = new Uint8Array(await res.arrayBuffer());
    await this.pictures.put(path, bytes, false).catch(() => undefined); // no room left: shown all the same
    return new Response(bytes as BodyInit);
  }

  private async handle(url: URL, init: RequestInit): Promise<Response> {
    const name = url.pathname.slice('/api/'.length);
    if (name === 'snapshot') return this.snapshot(url.searchParams.get('fresh') === '1');
    const post = init.method === 'POST';
    const handler = post ? routes[name]?.onRequestPost : routes[name]?.onRequestGet;
    if (!handler) return json({ error: 'not_found' }, 404);
    const { agent, timezone } = await this.names();
    const run = (gh: GitHub) => {
      const env: Env = { gh, VAULT_REPO: this.repo, VAULT_REF: this.ref, HYVAULT_TIMEZONE: timezone, ...(agent ? { HYVAULT_AGENT: agent } : {}) };
      return Promise.resolve(handler({ env, request: new Request(url, { method: init.method, headers: init.headers, body: init.body }) }));
    };
    const writer = await this.writer();
    if (name === 'picture') return this.picture(url, () => run(writer));
    if (!post) return run(writer);

    // What waits goes first, so that a change follows the ones before it.
    const before = this.lost, kept = about(this.shell).sha;
    this.unsure = false;
    if (await this.sendWaiting()) this.shell.changed();
    this.made = undefined;
    // What waited may have found its file under another name. The page learns it from the answer.
    const asked = await Promise.resolve().then(() => JSON.parse(String(init.body)) as Asked).catch((): Asked => ({}));
    const old: string[] = [];
    for (const c of inside(asked)) if (c.sha) {
      const to = this.waiting.went(c.path!, c.sha);
      if (to === c.path) continue;
      old.push(c.path!);
      c.path = to;
      init = { ...init, body: JSON.stringify(asked) };
    }
    const answer = async (res: Response, more: Partial<WriteResponse> = {}) => {
      const out = await res.json() as WriteResponse;
      return json({ ...out, files: [...out.files, ...old.map((path) => ({ path, sha: null }))], ...more }, res.status);
    };
    const offline = OFFLINE.has(name) && kept !== '';
    // GitHub refused an earlier change to the same file: this one waits behind it.
    if (this.lost === before && !(offline && this.waiting.holds(inside(asked).map((c) => c.path!)))) {
      const res = await run(writer);
      if (res.ok) {
        this.shell.changed();
        // No room left only means that it shows with the next copy.
        const made = this.lastMade();
        if (made && kept) try { this.waiting.saved(made.texts, kept); } catch { /* as above */ }
      }
      if (res.status < 500 || this.lost === before) return res.ok && old.length ? answer(res) : res;
    }
    if (!offline) throw new TypeError('offline');
    const made = this.unsure ? this.lastMade() : undefined;
    const res = await run(new Kept(this, await this.files(kept), made && { sha: made.sha, date: made.date, now: made.texts, told: made.merged, to: [] }));
    if (!res.ok) return res;
    this.shell.changed(); // asks for the widget's next refresh, which waits for a connection
    return answer(res, { waiting: true });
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
      throw new TypeError('offline');
    }
    if (res.ok) return res;
    const told = await res.clone().json() as { error: string };
    const message = this.explain(told, this.lost);
    return message ? json({ ...told, message }, res.status) : res;
  };
}
