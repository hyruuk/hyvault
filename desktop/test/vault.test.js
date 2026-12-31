import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { allowed, isRepo, mayWrite, newer, repository, Vault, writable } from '../src/vault.js';

const REPO = 'sam/my-vault', HOME = `/repos/${REPO}`, KEY = `github_pat_${'a'.repeat(30)}`, SHA = 'a'.repeat(40);
const folder = mkdtempSync(join(tmpdir(), 'hyvault-'));
after(() => rmSync(folder, { recursive: true }));

let sent, answers, vault;
const make = () => new Vault({
  folder, seal: (key) => `sealed ${[...key].reverse().join('')}`, unseal: (text) => [...text.slice(7)].reverse().join(''),
  fetch: async (url, init = {}) => {
    sent.push({ url: String(url), ...init });
    const next = answers.shift();
    if (!next) throw new TypeError('offline');
    return next;
  },
});
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

beforeEach(async () => {
  sent = [];
  answers = [json({ private: true, default_branch: 'main' })];
  vault = make();
  vault.disconnect();
  assert.deepEqual(await vault.connect(`https://github.com/${REPO}/`, ` ${KEY} `), {});
  sent = [];
});

test('a repository, however it is pasted', () => {
  for (const typed of [REPO, ` ${REPO} `, `https://github.com/${REPO}`, `github.com/${REPO}.git`, `https://www.github.com/${REPO}/`]) assert.equal(repository(typed), REPO);
  for (const bad of ['sam', 'sam/..', 'sam/a/b', '-sam/a', 'sam/a b']) assert.ok(!isRepo(bad), bad);
});

test('only this repository is reached', () => {
  for (const [method, path] of [['GET', ''], ['GET', '/commits/main'], ['GET', '/contents/a.md?ref=main'], ['POST', '/git/trees'], ['PATCH', '/git/refs/heads/main'], ['PUT', '/contents/notes/a.md']])
    assert.ok(allowed(REPO, method, HOME + path), method + path);
  for (const [method, path] of [['GET', '/user'], ['GET', `${HOME}-other/commits`], ['GET', `${HOME}/../other/commits`], ['GET', `${HOME}/contents/%2e%2e/x`], ['GET', `${HOME}/hooks`],
    ['DELETE', HOME], ['POST', `${HOME}/git/refs`], ['POST', `${HOME}/dispatches`], ['GET', `${HOME}/commits/a#b`], ['GET', `${HOME}/commits/é`]]) assert.ok(!allowed(REPO, method, path), method + path);
});

test('only the files of the vault are changed', () => {
  for (const path of ['notes/fleeting/A thought.md', 'tasks/a.md', 'knowledge/refused.json']) assert.ok(writable(path), path);
  for (const path of ['AGENTS.md', '.github/workflows/a.yml', 'notes/../AGENTS.md', 'notes/.hidden.md', 'config.yaml', 'notes/a.txt', 'notes//a.md']) assert.ok(!writable(path), path);
  const may = (method, path, body) => mayWrite(REPO, 'main', method, HOME + path, JSON.stringify(body));
  assert.ok(may('PATCH', '/git/refs/heads/main', { sha: SHA, force: false }));
  assert.ok(!may('PATCH', '/git/refs/heads/main', { sha: SHA, force: true }));
  assert.ok(!may('PATCH', '/git/refs/heads/main', { sha: SHA }));
  assert.ok(!may('PATCH', '/git/refs/heads/other', { sha: SHA, force: false }));
  const tree = (file, base = SHA) => may('POST', '/git/trees', { base_tree: base, tree: [{ mode: '100644', type: 'blob', ...file }] });
  assert.ok(tree({ path: 'notes/a.md', content: 'x' }));
  assert.ok(tree({ path: 'notes/a.md', sha: null }));
  assert.ok(tree({ path: 'attachments/2026/20260504-101112-abcd.jpg', sha: SHA }));
  assert.ok(tree({ path: 'attachments/.gitattributes', content: '* export-ignore\n' }));
  assert.ok(!tree({ path: 'notes/a.md', sha: SHA }));
  assert.ok(!tree({ path: 'AGENTS.md', content: 'x' }));
  assert.ok(!tree({ path: 'notes/a.md', content: 'x', mode: '120000' }));
  assert.ok(!tree({ path: 'notes/a.md', content: 'x' }, ''));
  assert.ok(may('POST', '/git/blobs', { encoding: 'base64', content: '/9j/4AAQ' }));
  assert.ok(!may('POST', '/git/blobs', { encoding: 'utf-8', content: 'x' }));
  assert.ok(!mayWrite(REPO, 'main', 'POST', `${HOME}/git/trees`, 'not json'));
});

test('a request is answered once, with the key', async () => {
  answers = [json({ ok: 1 })];
  const id = vault.hold('GET', `${HOME}/commits/main`, '');
  assert.equal((await vault.answer(id)).status, 200);
  assert.equal(sent[0].url, `https://api.github.com${HOME}/commits/main`);
  assert.equal(sent[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal((await vault.answer(id)).status, 403);
  assert.equal((await vault.answer('made up')).status, 403);
  assert.equal((await vault.answer(vault.hold('GET', '/user', ''))).status, 403);
  assert.equal(sent.length, 1);
});

test('no connection is said as such', async () => {
  const res = await vault.answer(vault.hold('GET', `${HOME}/commits/main`, ''));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('X-Offline'), 'TypeError');
});

test('a key that the system cannot open any more is not a lost connection', async () => {
  vault.unseal = () => { throw new Error('no'); };
  assert.equal((await vault.answer(vault.hold('GET', `${HOME}/commits/main`, ''))).status, 401);
});

test('the archive is fetched without the key, kept, then read without a connection', async () => {
  const ask = () => vault.answer(vault.hold('GET', `${HOME}/tarball/${SHA}`, ''));
  answers = [new Response(null, { status: 302, headers: { Location: 'https://codeload.github.com/x' } }), new Response('packed')];
  assert.equal(await (await ask()).text(), 'packed');
  assert.equal(sent[1].headers.Authorization, undefined);
  assert.equal(JSON.parse(vault.about()).sha, SHA);
  vault = make(); // opened another day
  assert.equal(await (await ask()).text(), 'packed');
  assert.equal(sent.length, 2);
  vault.forget();
  assert.equal((await ask()).status, 503);
  answers = [new Response(null, { status: 302, headers: { Location: 'https://example.org/x' } }), new Response('packed')];
  assert.equal((await ask()).status, 503);
});

test('a download that fails is tried again', async () => {
  const ask = () => vault.answer(vault.hold('GET', `${HOME}/tarball/${SHA}`, ''));
  assert.equal((await ask()).status, 503);
  answers = [new Response('packed')];
  assert.equal((await ask()).status, 200);
});

test('what is written offline stays, for this vault only', async () => {
  assert.equal(vault.kept('waiting'), '');
  assert.ok(vault.keep('waiting', '[1, "é"]'));
  assert.equal(make().kept('waiting'), '[1, "é"]');
  assert.ok(!vault.keep('../vault', 'x'));
  if (process.platform !== 'win32') assert.equal(statSync(join(folder, 'vault.json')).mode & 0o777, 0o600);
  answers = [json({ private: true, default_branch: 'main' })];
  await vault.connect('sam/another', '');
  assert.equal(vault.kept('waiting'), '');
  vault.disconnect();
  assert.ok(!readFileSync(join(folder, 'vault.json'), 'utf8').includes('sealed'));
});

test('a key that is wrong changes nothing', async () => {
  for (const [key, answer, said] of [['ghp_x', null, /all your repositories/], ['hello', null, /github_pat_/], [KEY, json({}, 401), /does not know/], [KEY, json({}, 404), /does not open/], [KEY, null, /did not answer/]]) {
    answers = answer ? [answer] : [];
    assert.match((await vault.connect('sam/another', key)).wrong, said);
  }
  answers = [json({ private: false })];
  assert.deepEqual(await vault.connect('sam/another', KEY), { open: true });
  assert.equal(JSON.parse(vault.about()).repo, REPO);
});

test('a newer version, when it has something for a computer', () => {
  const release = (tag_name, name = 'hyvault-1.10.0-linux.deb') => ({ tag_name, assets: [{ name, state: 'uploaded' }] });
  assert.equal(newer(release('v1.10.0'), '1.9.3'), '1.10.0');
  assert.equal(newer(release('v1.9.3'), '1.9.3'), '');
  assert.equal(newer(release('v1.10.0', 'hyvault-1.10.0.apk'), '1.9.3'), '');
  assert.equal(newer({}, '1.9.3'), '');
});
