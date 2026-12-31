// What the pages of the app (app/src/alone/, `npm run pages`) may ask of this computer: the same as on a phone
// (android: Pages.java, GitHub.java, Copy.java). They reach nothing else, and never see the key.
// No Electron here, so that test/ runs without a window.

import { randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';

export const API = 'https://api.github.com';
const MOST = 64 << 20;

export const isRepo = (name) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(name) && !/\/[.]{1,2}$/.test(name);
/** As typed or pasted: an address of GitHub gives its repository. */
export const repository = (typed) => typed.trim().replace(/^(https?:\/\/)?(www[.])?github[.]com\//, '').replace(/(\/+|[.]git)+$/, '');

/** To read this repository, and to commit to it. Nothing about the account or its other repositories. */
export function allowed(repo, method, path) {
  const home = `/repos/${repo}`;
  if (!path.startsWith(home)) return false;
  const rest = path.slice(home.length);
  if (rest.split('?')[0].split('/').some((part) => /^[.]{1,2}$/.test(part.replace(/%2e/gi, '.')))) return false;
  if (!/^[!-~]*$/.test(rest) || /[#\\]/.test(rest)) return false;
  switch (method) {
    case 'GET': return rest === '' || /^\/(commits|contents|git)([/?].*)?$/.test(rest);
    case 'POST': return /^\/git\/(trees|commits|blobs)$/.test(rest);
    case 'PATCH': return /^\/git\/refs\/heads\/[^?]+$/.test(rest);
    case 'PUT': return /^\/contents\/[^?]+$/.test(rest);
    default: return false;
  }
}

/** Tasks, notes and messages (app/shared/paths.ts). Never the rules, the skills or the settings of an assistant. */
export const writable = (path) => /^((inbox|tasks|projects|notes|admin|journal|watches|handoff|briefs|archive)\/((?![.])[^/\\\0]+\/)*(?![.])[^/\\\0]+[.]md|knowledge\/refused[.]json)$/.test(path);
const photo = (path) => /^attachments\/\d{4}\/\d{8}-\d{6}-[a-z0-9]{4}[.]jpg$/.test(path);
const photoRule = (path, content) => path === 'attachments/.gitattributes' && content === '* export-ignore\n';

/** On the branch of the vault only, on top of what is there, and only its own files. */
export function mayWrite(repo, branch, method, path, body) {
  const home = `/repos/${repo}`;
  try {
    const asked = JSON.parse(body);
    if (method === 'PUT') return asked.branch === branch && writable(decodeURIComponent(path.slice(`${home}/contents/`.length)));
    if (method === 'PATCH') return path === `${home}/git/refs/heads/${encodeURIComponent(branch)}` && asked.force === false;
    if (path === `${home}/git/commits`) return true;
    // A JPEG, in base64. It is nowhere until a commit names it.
    if (path === `${home}/git/blobs`) return asked.encoding === 'base64' && String(asked.content).startsWith('/9j/');
    if (path !== `${home}/git/trees` || !/^[0-9a-f]{40}$/.test(asked.base_tree)) return false;
    // A photo by its id, a text by its words. Without either, the file is removed.
    return asked.tree.every((file) => file.mode === '100644' && (file.sha != null
      ? photo(file.path) && file.content === undefined
      : writable(file.path) || photoRule(file.path, file.content)));
  } catch { return false; }
}

const refused = () => new Response(null, { status: 403 });
/** With the reason, for whoever looks for it. */
const offline = (err) => new Response(null, { status: 503, headers: { 'X-Offline': String(err?.cause?.code ?? err?.name ?? 'yes').replace(/\W/g, '') } });

export class Vault {
  #held = new Map();
  #downloads = new Map();

  /** `seal` and `unseal` keep the key as the system does. `api`: a server used for tests. */
  constructor({ folder, seal, unseal, fetch = globalThis.fetch, api = API }) {
    Object.assign(this, { folder, seal, unseal, fetch, api });
    mkdirSync(join(folder, 'kept'), { recursive: true, mode: 0o700 });
    try { this.settings = JSON.parse(readFileSync(join(folder, 'vault.json'), 'utf8')); } catch { this.settings = {}; }
  }

  get connected() { return !!this.settings.sealed; }

  /** On the disk when this returns, and never half written. */
  #write(name, data) {
    const to = join(this.folder, name), part = `${to}.part`;
    const file = openSync(part, 'w', 0o600);
    try {
      const bytes = Buffer.from(data);
      for (let at = 0; at < bytes.length;) at += writeSync(file, bytes, at);
      fsyncSync(file);
    } finally { closeSync(file); }
    renameSync(part, to);
  }

  #set(settings) {
    this.settings = settings;
    this.#write('vault.json', JSON.stringify(settings));
  }

  // ---------------------------------------------------------------- what the pages can call (app/src/alone/shell.ts)

  about() {
    const { repo = '', ref = 'main', copy = '' } = this.settings;
    return JSON.stringify({ repo, ref, sha: copy, computer: true });
  }

  hold(method, path, body) {
    const id = randomUUID();
    this.#held.set(id, [String(method), String(path), String(body)]);
    return id;
  }

  #kept(name) {
    if (!/^[a-z]{1,9}$/.test(name)) throw new Error('Not a name');
    return join('kept', `${this.settings.repo.replace('/', '~')}~${name}`);
  }

  keep(name, text) {
    try { this.#write(this.#kept(name), String(text)); return true; } catch { return false; }
  }

  kept(name) {
    try { return readFileSync(join(this.folder, this.#kept(name)), 'utf8'); } catch { return ''; }
  }

  forget() {
    rmSync(join(this.folder, 'vault.tar.gz'), { force: true });
    if (this.settings.copy) this.#set({ ...this.settings, copy: '' });
  }

  // ---------------------------------------------------------------- answers

  /** The answer to `/github/<id>`: only what the code of the pages has just asked for. A picture in a note cannot. */
  async answer(id, accept = '*/*') {
    const held = this.#held.get(id);
    this.#held.delete(id);
    if (!held || !this.connected) return refused();
    // The system lost what opens the key: the pages ask for another, as when GitHub refuses it.
    try { this.unseal(this.settings.sealed); } catch { return new Response(null, { status: 401 }); }
    const [method, path, body] = held, { repo, ref } = this.settings;
    const [sha] = method === 'GET' && path.startsWith(`/repos/${repo}/tarball/`) && /^[0-9a-f]{40}$/.exec(path.slice(`/repos/${repo}/tarball/`.length)) || [];
    if (sha) {
      try { return new Response(await this.archive(sha), { headers: { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' } }); }
      catch (err) { return err instanceof RangeError ? refused() : offline(err); }
    }
    if (!allowed(repo, method, path) || (method !== 'GET' && !mayWrite(repo, ref, method, path, body))) return refused();
    try {
      return await this.#send(method, path, accept, method === 'GET' ? undefined : body);
    } catch (err) { return offline(err); }
  }

  async #send(method, path, accept, body) {
    const res = await this.#ask(path, { method, accept, body });
    const bytes = await res.arrayBuffer();
    // A redirect would mean that the repository was renamed.
    const status = res.status >= 300 && res.status < 400 ? 404 : res.status;
    return new Response(status === 204 ? null : bytes, { status, headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/octet-stream', 'Cache-Control': 'no-store' } });
  }

  #ask(path, { method = 'GET', accept, body, key = this.unseal(this.settings.sealed) }) {
    return this.fetch(this.api + path, {
      method, body, redirect: 'manual', signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': '2022-11-28', Accept: accept, 'User-Agent': 'hyvault-app', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    });
  }

  /** The files of a commit: the copy kept here when it is that one, or a new copy from GitHub. */
  archive(sha) {
    if (sha === this.settings.copy) {
      try { return readFileSync(join(this.folder, 'vault.tar.gz')); } catch { /* removed by someone */ }
    }
    let download = this.#downloads.get(sha);
    if (!download) {
      download = this.#download(sha).finally(() => this.#downloads.delete(sha));
      this.#downloads.set(sha, download);
    }
    return download;
  }

  async #download(sha) {
    const { repo, sealed } = this.settings, path = `/repos/${repo}/tarball/${sha}`;
    let res = await this.#ask(path, { accept: 'application/vnd.github+json' });
    if ([301, 302, 307].includes(res.status)) {
      const to = new URL(res.headers.get('Location') ?? '', this.api + path);
      const known = to.protocol === 'https:' && to.host === 'codeload.github.com' && !to.username && !to.password;
      const test = this.api !== API && to.host === new URL(this.api).host;
      if (!known && !test) throw new Error('Unexpected address for a file');
      res = await this.fetch(to, { redirect: 'manual', headers: { 'User-Agent': 'hyvault-app' } }); // without the key
    }
    if (res.status !== 200) throw new Error(`GitHub answered ${res.status}`);
    const parts = [];
    let total = 0;
    for await (const part of res.body) {
      if ((total += part.length) > MOST) throw new RangeError('This vault is too large');
      parts.push(part);
    }
    const bytes = Buffer.concat(parts);
    // Disconnected, or connected elsewhere, meanwhile: nothing is kept.
    if (sealed === this.settings.sealed && repo === this.settings.repo) {
      this.#write('vault.tar.gz', bytes);
      this.#set({ ...this.settings, copy: sha });
    }
    return bytes;
  }

  // ---------------------------------------------------------------- the connection

  /** {wrong}, or {open: true} when anyone can read this repository and `anyway` was not said, or {}. */
  async connect(typed, pasted, anyway = false) {
    const repo = repository(String(typed)), before = this.settings;
    let key = String(pasted).trim();
    if (!isRepo(repo)) return { wrong: 'Enter the repository as owner/name, like sam/my-vault.' };
    if (!key && before.sealed) {
      try { key = this.unseal(before.sealed); } catch { return { wrong: 'Paste a new key.' }; }
    }
    if (key.startsWith('ghp_')) return { wrong: 'This key opens all your repositories. Make one for your vault only, with the button above.' };
    if (!/^github_pat_[A-Za-z0-9_]{20,300}$/.test(key)) return { wrong: 'Paste the key made by GitHub. It starts with github_pat_.' };
    let found;
    try {
      const res = await this.#ask(`/repos/${repo}`, { accept: 'application/vnd.github+json', key });
      if (res.status !== 200) return { wrong: res.status === 401 ? 'GitHub does not know this key. Copy it again, or make a new one.'
        : res.status === 404 || res.status === 403 || res.status === 301 ? `This key does not open ${repo}. Check the name, and that you picked it when you made the key.`
        : `GitHub answered ${res.status}. Try again in a moment.` };
      found = await res.json();
    } catch { return { wrong: 'GitHub did not answer. Check your connection.' }; }
    if (found.private === false && !anyway) return { open: true };
    const ref = found.default_branch ?? 'main';
    let sealed;
    try { sealed = this.seal(key); } catch { return { wrong: 'The key could not be saved securely.' }; }
    const same = repo === before.repo && ref === before.ref;
    if (!same) this.forget();
    this.#set({ repo, ref, sealed, copy: same ? this.settings.copy ?? '' : '' });
    return {};
  }

  disconnect() {
    this.forget();
    this.#held.clear();
    rmSync(join(this.folder, 'kept'), { recursive: true, force: true });
    mkdirSync(join(this.folder, 'kept'), { mode: 0o700 });
    this.#set({});
  }
}

/** 1.2.3 of a release, when it is newer than this app and has something for a computer. */
export function newer(release, version) {
  const number = (text) => { const m = /^v?(\d+)[.](\d+)[.](\d+)$/.exec(text ?? ''); return m ? m[1] * 1e6 + m[2] * 1e3 + +m[3] : 0; };
  const here = release?.assets?.some(({ name, state }) => state === 'uploaded' && /^hyvault-[\d.]+-(linux|windows|mac)/.test(name));
  return here && number(release.tag_name) > number(version) ? release.tag_name.replace(/^v/, '') : '';
}
