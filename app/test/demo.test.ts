// The public demo: the dashboard's handlers over an invented vault in memory.
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { ChangesPage } from '../functions/api/changes';
import type { ChangedFile } from '../shared/changes';
import { canUndoPath } from '../shared/changes';
import type { Snapshot } from '../shared/types';
import { proposedTasks, todayTasks } from '../shared/tasks';
import { openForOwner } from '../src/lib/data';
import { MemoryGitHub } from '../src/demo/github';
import { demoFetch } from '../src/demo/server';
import { demoVault, fill } from '../src/demo/vault';

const read = (name: string) => readFileSync(new URL(`../demo/${name}.txt`, import.meta.url), 'utf8');
const now = new Date('2030-05-14T05:00:00Z');

function open() {
  const { files, past } = demoVault(read('vault'), read('history'), 'UTC', now);
  const outside = vi.fn();
  const fetch = demoFetch(new MemoryGitHub(files, past), outside as never);
  vi.stubGlobal('fetch', fetch);
  const get = async <T>(path: string) => (await (await fetch(path)).json()) as T;
  const post = async (path: string, body: unknown) => fetch(path, { method: 'POST', body: JSON.stringify(body) });
  return { get, post, outside, snapshot: () => get<Snapshot>('/api/snapshot?fresh=1') };
}

it('counts dates from today', () => {
  expect(fill('{{0}} {{-14}} {{+20 file}} {{-140 year}} {{zone}}', '2030-05-14', 'Asia/Tokyo')).toBe('2030-05-14 2030-04-30 20300603 2029 Asia/Tokyo');
  expect(read('vault') + read('history')).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
});

it('opens on a day with something in every part', async () => {
  const { items, knowledge, config } = await open().snapshot();
  expect(items.filter((i) => i.error)).toEqual([]);
  expect(config.timezone).toBe('UTC');
  expect(todayTasks(items, '2030-05-14')).toHaveLength(3);
  expect(proposedTasks(items, '2030-05-14', [])).toHaveLength(2);
  expect(openForOwner(items)).toHaveLength(2);
  expect(Object.keys(knowledge).sort()).toEqual(['graph', 'papers', 'related', 'themes']);
  const paths = new Set(items.map((i) => i.path));
  for (const n of (knowledge.graph as { nodes: Array<{ id: string }> }).nodes) expect(paths).toContain(n.id);
});

it('saves in memory and never calls outside', async () => {
  const { post, snapshot, outside } = open();
  const task = (await snapshot()).items.find((i) => i.path === 'tasks/return-the-tide-gauge.md')!;
  const commit = (sha: string) => post('/api/commit', { changes: [{ path: task.path, sha, fm: { status: 'done' } }], message: 'done task', ref: 'main' });
  expect((await commit(task.sha)).status).toBe(200);
  expect((await commit('a'.repeat(40))).status).toBe(409);
  expect((await snapshot()).items.find((i) => i.path === task.path)!.fm.status).toBe('done');
  expect((await post('/api/nothing', {})).status).toBe(404);
  expect(outside).not.toHaveBeenCalled();
});

it('lists what the assistant changed, and takes each change back', async () => {
  const first = open();
  const { changes } = await first.get<ChangesPage>('/api/changes?by=agent&page=1');
  expect(changes.length).toBeGreaterThan(6);
  expect(changes.every((c, i) => Date.parse(c.at) <= now.getTime() && (!i || c.at <= changes[i - 1].at))).toBe(true);
  for (const { commit } of changes) {
    const { get, post, snapshot } = open();
    const { files } = await get<{ files: ChangedFile[] }>(`/api/changes?commit=${commit}`);
    expect(files.length).toBeGreaterThan(0);
    const paths = files.map((f) => f.path).filter(canUndoPath);
    const before = await snapshot();
    expect([commit, (await post('/api/undo', { commit, paths, message: 'undo' })).status]).toEqual([commit, 200]);
    expect((await snapshot()).items).not.toEqual(before.items);
  }
});

it('captures a thought and edits a note', async () => {
  const { post, snapshot } = open();
  const capture = { path: 'inbox/20300514-0500-fog.md', fm: { type: 'capture' }, body: 'Fog again.\n', message: 'capture' };
  expect((await post('/api/create', capture)).status).toBe(201);
  expect((await post('/api/create', capture)).status).toBe(409);
  const note = (await snapshot()).items.find((i) => i.path.startsWith('notes/'))!;
  const edit = { path: note.path, sha: note.sha, body: 'Written again.\n', message: 'edit' };
  expect((await post('/api/write', edit)).status).toBe(200);
  expect((await post('/api/write', { ...edit, sha: 'a'.repeat(40) })).status).toBe(409);
  const { items } = await snapshot();
  expect(items.find((i) => i.path === note.path)!.body).toBe('Written again.\n');
  expect(items.some((i) => i.path === capture.path)).toBe(true);
});
