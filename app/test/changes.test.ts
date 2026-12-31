import { afterEach, expect, it, vi } from 'vitest';
import { onRequestGet } from '../functions/api/changes';
import { onRequestPost } from '../functions/api/undo';
import { canUndoPath, commitText, untouchedSince } from '../shared/changes';
import { contentsRes, jsonRes, mockFetch } from './helpers';

const env = { GITHUB_TOKEN: 'fixture', VAULT_REPO: 'demo/data' };
const commit = 'c'.repeat(40);
const parent = 'b'.repeat(40);
const head = 'd'.repeat(40);
afterEach(() => vi.unstubAllGlobals());

const get = (query: string) => onRequestGet({ env, request: new Request(`https://example.org/api/changes?${query}`) });
const undo = (body: object) =>
  onRequestPost({ env, request: new Request('https://example.org/api/undo', { method: 'POST', body: JSON.stringify({ commit, message: 'undo "seeds"', ref: 'main', ...body }) }) });

const FILES = [
  { filename: 'tasks/order-seeds.md', status: 'added', sha: 'task1', patch: '@@ -0,0 +1 @@\n+hello' },
  { filename: 'notes/fleeting/Bees.md', status: 'modified', sha: 'bees2' },
  { filename: 'inbox/20300514-0815-seeds.md', status: 'removed', sha: 'gone' },
  { filename: 'handoff/20300514-0900-agent-to-owner-seeds.md', status: 'added', sha: 'msg' },
  { filename: 'notes/fleeting/New.md', previous_filename: 'notes/fleeting/Old.md', status: 'renamed', sha: 'moved' },
  { filename: 'docs/notes.md', status: 'modified', sha: 'doc' },
];

/** GitHub with the commit above; `now` = the blobs on the branch today. */
function repo(now: Record<string, string>, parents = [{ sha: parent }]) {
  const mock = mockFetch([({ method, url }) => {
    if (url.endsWith(`/commits/${commit}`)) return jsonRes({ parents, files: FILES });
    if (url.includes('/git/ref/heads/')) return jsonRes({ object: { sha: head } });
    if (url.includes('/git/commits/')) return jsonRes({ tree: { sha: 'base' } });
    if (url.endsWith('/git/trees')) return jsonRes({ sha: 'tree' });
    if (url.endsWith('/git/commits')) return jsonRes({ sha: 'undone' });
    if (method === 'PATCH') return jsonRes({});
    const file = decodeURIComponent(url.match(/\/contents\/(.+)\?/)?.[1] ?? '');
    if (url.endsWith(`ref=${parent}`)) return contentsRes(file, `before ${file}`, 'old');
    if (url.endsWith(`ref=${head}`) && now[file]) return contentsRes(file, 'now', now[file]);
  }]);
  vi.stubGlobal('fetch', mock.fn);
  return mock.calls;
}
const tree = (calls: ReturnType<typeof repo>) => calls.find((c) => c.url.endsWith('/git/trees'))?.body.tree;

it('reads the subject of the commits of one author only', () => {
  expect(commitText('agent: file the seeds\n\nmore', 'agent')).toBe('File the seeds');
  expect(commitText('app: file the seeds', 'agent')).toBeNull();
  expect(commitText('agent-2: file the seeds', 'agent')).toBeNull();
  expect(commitText('agent:', 'agent')).toBeNull();
});

it('lists the commits of the assistant and says when there are more', async () => {
  const log = (message: string, sha: string) => ({ sha, commit: { message, committer: { date: '2030-05-14T08:15:00Z' } } });
  const full = Array.from({ length: 100 }, (_, i) => log(i === 3 ? 'agent: add a task' : 'app: pick a task', String(i)));
  const { fn, calls } = mockFetch([({ url }) => (url.includes('page=1') && !url.includes('&page=2') ? jsonRes(full) : jsonRes([log('agent: first', 'z')]))]);
  vi.stubGlobal('fetch', fn);
  expect(await (await get('by=agent')).json()).toEqual({ changes: [{ commit: '3', text: 'Add a task', at: '2030-05-14T08:15:00Z' }], next: 2 });
  expect(await (await get('by=agent&page=2')).json()).toMatchObject({ next: null });
  expect(calls[0].url).toContain('sha=main');
  for (const q of ['', 'by=../x', 'by=agent&page=0', 'by=agent&page=x', 'commit=main']) expect((await get(q)).status).toBe(400);
});

it('gives the content files of a commit, a rename as a removal and an addition', async () => {
  repo({});
  const { files } = await (await get(`commit=${commit}`)).json();
  expect(files.map((f: { kind: string; path: string; sha: string | null }) => [f.kind, f.path, f.sha])).toEqual([
    ['added', 'tasks/order-seeds.md', 'task1'],
    ['edited', 'notes/fleeting/Bees.md', 'bees2'],
    ['removed', 'inbox/20300514-0815-seeds.md', null],
    ['added', 'handoff/20300514-0900-agent-to-owner-seeds.md', 'msg'],
    ['removed', 'notes/fleeting/Old.md', null],
    ['added', 'notes/fleeting/New.md', 'moved'],
  ]);
  expect(files[0].diff).toContain('+hello');
});

it('undoes an addition, an edit and a removal in one commit', async () => {
  const calls = repo({ 'tasks/order-seeds.md': 'task1', 'notes/fleeting/Bees.md': 'bees2' });
  const res = await undo({ paths: ['tasks/order-seeds.md', 'notes/fleeting/Bees.md', 'inbox/20300514-0815-seeds.md'] });
  expect(res.status).toBe(200);
  expect(tree(calls)).toMatchObject([
    { path: 'tasks/order-seeds.md', sha: null },
    { path: 'notes/fleeting/Bees.md', content: 'before notes/fleeting/Bees.md' },
    { path: 'inbox/20300514-0815-seeds.md', content: 'before inbox/20300514-0815-seeds.md' },
  ]);
  expect(calls.find((c) => c.url.endsWith('/git/commits'))?.body.message).toBe('app: undo "seeds"');
});

it('writes nothing when a file changed since', async () => {
  for (const now of [{ 'tasks/order-seeds.md': 'edited-later' }, {}, { 'tasks/order-seeds.md': 'task1', 'inbox/20300514-0815-seeds.md': 'back' }]) {
    const calls = repo(now as Record<string, string>);
    expect((await undo({ paths: ['tasks/order-seeds.md', 'inbox/20300514-0815-seeds.md'] })).status).toBe(409);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  }
});

it('refuses records, foreign files, merges and other branches', async () => {
  const calls = repo({});
  const ok = 'tasks/order-seeds.md';
  for (const body of [
    { paths: ['handoff/20300514-0900-agent-to-owner-seeds.md'] },
    { paths: ['tasks/other.md'] }, { paths: ['../x.md'] }, { paths: ['docs/notes.md'] },
    { paths: [] }, { paths: [ok, ok] }, { paths: Array.from({ length: 19 }, (_, i) => `tasks/${i}.md`) }, { paths: [ok], commit: 'main' },
  ]) expect((await undo(body)).status).toBe(400);
  expect((await undo({ paths: [ok], ref: 'other' })).status).toBe(409);
  repo({}, [{ sha: parent }, { sha: head }]);
  expect((await undo({ paths: [ok] })).status).toBe(400);
  expect(calls.every((c) => c.method === 'GET')).toBe(true);
});

it('knows what can still be undone', () => {
  expect(canUndoPath('notes/fleeting/Bees.md')).toBe(true);
  expect(canUndoPath('briefs/20300514-morning.md')).toBe(false);
  expect(canUndoPath('knowledge/graph.json')).toBe(false);
  expect(untouchedSince({ path: 'a', kind: 'added', sha: 'x' }, 'x')).toBe(true);
  expect(untouchedSince({ path: 'a', kind: 'added', sha: 'x' }, undefined)).toBe(false);
  expect(untouchedSince({ path: 'a', kind: 'removed', sha: null }, undefined)).toBe(true);
  expect(untouchedSince({ path: 'a', kind: 'removed', sha: null }, 'y')).toBe(false);
});
