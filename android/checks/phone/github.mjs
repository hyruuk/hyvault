// A small GitHub for the test on a phone: the invented vault of the demo, over HTTP.
//   node github.mjs PORT OWNER/NAME KEY
// It answers what the app asks (functions/lib/github.ts, GitHub.java), for one key. `/test/...` is for drive.py:
//   GET  /test/commits                     newest first, with the text of the files they changed
//   POST /test/commit {message, files}     a change made somewhere else: {path: text, or null to remove it}
//   POST /test/state {offline, status}     no answer at all, or this status to everything
//   POST /test/state {release, version}    a newer app, a file on this computer, in the public release of hyvault

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = fileURLToPath(new URL('../../../app/', import.meta.url));
const [PORT, REPO, KEY] = process.argv.slice(2);

const { createServer: vite } = await import(pathToFileURL(createRequire(APP).resolve('vite')).href);
const tools = await vite({ root: APP, configFile: false, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
const [{ MemoryGitHub }, { demoVault }, { buildTar, gzip }] = await Promise.all(
  ['/src/demo/github.ts', '/src/demo/vault.ts', '/test/helpers.ts'].map((path) => tools.ssrLoadModule(path)));

const read = (name) => readFileSync(`${APP}demo/${name}.txt`, 'utf8');
const { files, past } = demoVault(read('vault'), read('history'), 'UTC');
const memory = new MemoryGitHub(files, past);
// Two more repositories that the key opens: one with a single note, one where nothing was ever saved.
const [OWNER] = REPO.split('/'), OTHER = `${OWNER}/other-vault`, EMPTY = `${OWNER}/empty-vault`;
// The public repository of hyvault, as given to build-local.sh: HYVAULT_RELEASES.
const TOOL = `/repos/${OWNER}/hyvault`;
const other = new MemoryGitHub(new Map([['notes/fleeting/Only this one.md', '---\ntype: note\nkind: fleeting\ncreated: 2026-05-04\nsource: owner\n---\nAlone here.\n']]), []);
const state = { offline: false, status: 0, release: '', version: '' };

const ask = async (method, path, body) => {
  const res = await memory.fetch(`https://api.github.com/repos/${REPO}${path}`, { method, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res.json();
};

async function commit(message, changes) {
  const tree = await ask('POST', '/git/trees', { tree: Object.entries(changes).map(([path, content]) => (content === null ? { path, sha: null } : { path, content })) });
  const { sha } = await ask('POST', '/git/commits', { message, tree: tree.sha });
  await ask('PATCH', '/git/refs/heads/main', { sha });
  return { sha };
}

async function commits() {
  const list = await ask('GET', '/commits');
  return Promise.all(list.slice(0, 80).map(async ({ sha, commit: { message } }) => {
    const { files: changed } = await ask('GET', `/commits/${sha}`);
    const text = async ({ filename, status }) => [filename, status === 'removed' ? null : filename.endsWith('.jpg') ? 'a photo'
      : Buffer.from((await ask('GET', `/contents/${encodeURIComponent(filename)}?ref=${sha}`)).content, 'base64').toString()];
    // The first commit holds the whole vault.
    return { sha, message, files: changed.length > 20 ? {} : Object.fromEntries(await Promise.all(changed.map(text))) };
  }));
}

/** How GitHub packs a commit: one folder around everything, and the commit in a first header. */
const archive = async (from, sha) => gzip(buildTar(from.files().map(({ path, data }) => ({ path: `${REPO.replace('/', '-')}-${sha.slice(0, 7)}/${path}`, content: Buffer.from(data).toString() })), sha));

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

async function answer(req, url, body) {
  const goTo = (path) => new Response(null, { status: 302, headers: { Location: `http://${req.headers.host}${path}` } });
  if (url.pathname === '/test/commits') return json(await commits());
  if (url.pathname === '/test/commit') { const { message, files: changes } = JSON.parse(body); return json(await commit(message, changes)); }
  if (url.pathname === '/test/state') return json(Object.assign(state, JSON.parse(body)));
  if (url.pathname === '/files/app') return new Response(readFileSync(state.release));
  // The archive itself is behind a signed address: it must not get the key.
  const [, from, packed] = /^\/codeload\/(\w[\w-]*)\/([0-9a-f]{40})$/.exec(url.pathname) ?? [];
  if (packed) {
    if (req.headers.authorization) return json({ message: 'The key does not belong here' }, 400);
    return new Response(await archive(from === OTHER.split('/')[1] ? other : memory, packed), { headers: { 'Content-Type': 'application/x-gzip' } });
  }
  if (state.status) return json({ message: 'As asked by the test' }, state.status);
  if (url.pathname.startsWith(TOOL)) {
    if (req.headers.authorization) return json({ message: 'The key does not belong here' }, 400);
    if (state.release && url.pathname === `${TOOL}/releases/latest`) return json({ assets: [{ id: 7, name: `hyvault-${state.version}.apk`, state: 'uploaded' }] });
    if (state.release && url.pathname === `${TOOL}/releases/assets/7`) return goTo('/files/app');
    return json({ message: 'Not Found' }, 404);
  }
  if (req.headers.authorization !== `Bearer ${KEY}`) return json({ message: 'Bad credentials' }, 401);
  const home = [REPO, OTHER, EMPTY].map((name) => `/repos/${name}`).find((at) => url.pathname === at || url.pathname.startsWith(`${at}/`));
  if (!home) return json({ message: 'Not Found' }, 404);
  const name = home.slice('/repos/'.length), rest = url.pathname.slice(home.length);
  if (!rest) return json({ full_name: name, private: true, default_branch: 'main' });
  if (name === EMPTY) return json({ message: 'Git Repository is empty.' }, 409);
  const sha = /^\/tarball\/([0-9a-f]{40})$/.exec(rest)?.[1];
  if (sha) return goTo(`/codeload/${name.split('/')[1]}/${sha}`);
  return (name === OTHER ? other : memory).fetch(`https://api.github.com${url.pathname}${url.search}`, { method: req.method, headers: { Accept: req.headers.accept ?? '*/*' }, ...(body ? { body } : {}) });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://github.test');
  const test = url.pathname.startsWith('/test/');
  if (state.offline && !test) return req.socket.destroy();
  const parts = [];
  for await (const part of req) parts.push(part);
  const out = await answer(req, url, Buffer.concat(parts).toString()).catch((err) => json({ message: String(err) }, 500));
  if (!test) console.log(req.method, req.url, out.status);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(Number(PORT), () => console.log('ready'));
