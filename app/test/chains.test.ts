import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { afterOf, chainOrder, chainStart, chainStep, isBlocked, mergeLinks, restsInChain, stepBefore, stepsAfter, unlockedBy, wouldLoop } from '../shared/chains';
import { patchFile } from '../shared/frontmatter';
import { donePatch, proposedTasks, slugOf, todayTasks } from '../shared/tasks';
import type { Item } from '../shared/types';
import { buildTar, gzip, jsonRes, mockFetch } from './helpers';

const today = '2030-05-10';
const task = (slug: string, after?: unknown, fm: Record<string, unknown> = {}): Item => ({
  type: 'task', path: `tasks/${slug}.md`, sha: 's', body: '', fm: { type: 'task', title: slug, status: 'open', ...(after === undefined ? {} : { after }), ...fm },
});
const get = (items: Item[], slug: string) => items.find((i) => slugOf(i.path) === slug)!;
const blocked = (items: Item[]) => items.filter((i) => isBlocked(items, i)).map((i) => slugOf(i.path));
const steps = (items: Item[], slug: string) => {
  const s = chainStep(items, get(items, slug));
  return s && `${s.step}/${s.total}`;
};
const done = { status: 'done', done: '2030-05-01' };

/** Five steps; the fourth also unlocks three side tasks. */
const greenhouse = () => [
  task('measure', undefined, done), task('order', 'measure'), task('build', 'order'), task('plant', 'build'), task('water', 'plant'),
  task('label', 'plant'), task('photograph', 'plant'), task('tidy', 'plant'), task('unrelated'),
];

it('blocks every step after the current one and counts along the longest line', () => {
  const items = greenhouse();
  expect(blocked(items)).toEqual(['build', 'plant', 'water', 'label', 'photograph', 'tidy']);
  expect(['measure', 'order', 'plant', 'water', 'tidy', 'unrelated'].map((s) => steps(items, s))).toEqual(['1/5', '2/5', '4/5', '5/5', '5/5', undefined]);
  expect(chainStart(items, get(items, 'tidy'))).toBe(items[0]);
  expect(chainStart(items, get(items, 'unrelated'))).toBeUndefined();
});

it('gives each branch of an uneven fork its own total, the longest branch first', () => {
  const items = [task('a'), task('aside', 'a'), task('b', 'a'), task('c', 'b')];
  expect(['a', 'b', 'c', 'aside'].map((s) => steps(items, s))).toEqual(['1/3', '2/3', '3/3', '2/2']);
  expect(stepsAfter(items, items[0]).map((i) => i.fm.title)).toEqual(['b', 'aside']);
  expect([...items].sort(chainOrder(items)).map((i) => i.fm.title)).toEqual(['a', 'b', 'c', 'aside']);
});

it('unlocks all branches at once, except steps that also wait for a date or a person', () => {
  const items = [task('a'), task('b', 'a'), task('c', 'a', { status: 'today' }), task('late', 'a', { status: 'scheduled', scheduled: '2030-06-01' }),
    task('asked', 'a', { status: 'waiting', waiting_on: 'someone' }), task('d', 'b')];
  const next = unlockedBy(items, items[0], donePatch(items[0].fm, today, today + 'T10:00'), today);
  expect(next.map((i) => i.fm.title)).toEqual(['b', 'c']);
  expect(isBlocked(items, items[3])).toBe(true);
  expect(unlockedBy(items, items[0], { status: 'waiting' }, today)).toEqual([]);
});

it('does not block on a missing, dropped or invalid predecessor', () => {
  const items = [task('gone', 'deleted-long-ago'), task('dropped', undefined, { status: 'dropped' }), task('free', 'dropped'),
    task('number', 12), task('list', ['free']), task('map', { a: 1 }), task('nothing', null), task('blank', '  '), task('proto', '__proto__')];
  expect(blocked(items)).toEqual([]);
  for (const it of items) expect(chainStep(items, it)).toBeUndefined();
  expect(items.map(afterOf).filter(Boolean)).toEqual(['deleted-long-ago', 'dropped', '__proto__']);
  const archived = [{ ...task('old'), path: 'archive/tasks/old.md' }, task('new', 'old')];
  expect(blocked(archived)).toEqual([]);
});

it('ignores self references and cycles, and still orders what hangs from them', () => {
  const items = [task('self', 'self'), task('a', 'c'), task('b', 'a'), task('c', 'b'), task('tail', 'c'), task('end', 'tail')];
  expect(blocked(items)).toEqual(['tail', 'end']);
  expect(steps(items, 'self')).toBeUndefined();
  expect(steps(items, 'a')).toBeUndefined();
  expect(steps(items, 'end')).toBe('3/3');
  expect(wouldLoop(items, items[0], 'self')).toBe(true);
  expect(wouldLoop(items, items[0], 'end')).toBe(false);
});

it('refuses loops, also through steps that could be restored', () => {
  const items = [task('a'), task('b', 'a', { status: 'dropped' }), task('c', 'b'), task('d')];
  expect(wouldLoop(items, items[0], 'c')).toBe(true);
  expect(wouldLoop(items, items[0], 'd')).toBe(false);
  expect(wouldLoop(items, items[2], 'a')).toBe(false);
});

it('counts a recurring predecessor as finished after its first completion', () => {
  const before = [task('rinse', undefined, { recurrence: 'daily' }), task('sow', 'rinse')];
  expect(blocked(before)).toEqual(['sow']);
  const patch = donePatch(before[0].fm, today, today + 'T10:00');
  expect(unlockedBy(before, before[0], patch, today)).toEqual([before[1]]);
  const later = [task('rinse', undefined, { recurrence: 'daily', status: 'scheduled', done: today }), task('sow', 'rinse')];
  expect(blocked(later)).toEqual([]);
  expect(unlockedBy(later, later[0], patch, today)).toEqual([]);
  // restored after being done once: not recurring, so not finished
  expect(blocked([task('a', undefined, { done: today }), task('b', 'a')])).toEqual(['b']);
});

it('keeps blocked and freshly unlocked steps out of the review', () => {
  const at = (fm: Record<string, unknown>, day = today) => {
    const items = [task('a', undefined, fm), task('b', 'a', { created: '2029-01-01' })];
    return restsInChain(items, items[1], day, 30);
  };
  expect(at({})).toBe(true);
  expect(at(done)).toBe(true);
  expect(at(done, '2030-05-31')).toBe(false);
  expect(at({ status: 'done' })).toBe(false);
  expect(at({ status: 'dropped' })).toBe(false);
});

const merge = (items: Item[], from: string, into: string) => Object.fromEntries([...mergeLinks(items, get(items, from), get(items, into))].map(([p, a]) => [slugOf(p), a]));

it('repoints the followers of a merged task', () => {
  expect(merge([task('a'), task('b'), task('c', 'a'), task('d', 'a', done)], 'a', 'b')).toEqual({ c: 'b', d: 'b' });
  // the target takes the place of the source, unless it has its own
  expect(merge([task('p'), task('a', 'p'), task('b'), task('c', 'a')], 'a', 'b')).toEqual({ b: 'p', c: 'b' });
  expect(merge([task('p'), task('o'), task('a', 'p'), task('b', 'o'), task('c', 'a')], 'a', 'b')).toEqual({ c: 'b' });
  expect(merge([task('a', 'gone'), task('b')], 'a', 'b')).toEqual({});
});

it('merges along a chain without closing a loop', () => {
  // into the next step, a later step, and the previous one
  expect(merge([task('p'), task('a', 'p'), task('b', 'a'), task('side', 'a')], 'a', 'b')).toEqual({ b: 'p', side: 'b' });
  expect(merge([task('a'), task('b', 'a')], 'a', 'b')).toEqual({ b: null });
  expect(merge([task('p'), task('a', 'p'), task('x', 'a'), task('b', 'x'), task('side', 'a')], 'a', 'b')).toEqual({ x: 'p', side: 'b' });
  expect(merge([task('b'), task('a', 'b'), task('c', 'a')], 'a', 'b')).toEqual({ c: 'b' });
  expect(merge([task('b'), task('p', 'b'), task('a', 'p'), task('c', 'a')], 'a', 'b')).toEqual({ c: 'b' });
});

it('never adds a loop nor leaves a link to the merged task, whatever the graph', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const loops = (items: Item[]) => items.filter((i) => typeof i.fm.after === 'string' && wouldLoop(items, i, i.fm.after)).length;
  for (let run = 0; run < 3000; run++) {
    const n = 2 + rnd(6);
    const items = Array.from({ length: n }, (_, i) => task(`t${i}`, rnd(4) ? `t${rnd(n + 1)}` : undefined));
    const from = rnd(n);
    const into = (from + 1 + rnd(n - 1)) % n;
    const links = mergeLinks(items, items[from], items[into]);
    const merged = items.filter((_, i) => i !== from).map((i) => (links.has(i.path) ? { ...i, fm: { ...i.fm, after: links.get(i.path) } } : i));
    expect(merged.some((i) => i.fm.after === `t${from}`)).toBe(false);
    if (!loops(items)) expect(loops(merged)).toBe(0);
    // whatever the links, someone can always start
    expect(merged.some((i) => !isBlocked(merged, i))).toBe(true);
  }
});

it('writes the field in its place', () => {
  expect(patchFile('---\ntype: task\ntitle: Sow\nstatus: open\ncreated: 2030-01-01\n---\n', { after: 'rinse' })).toBe('---\ntype: task\ntitle: Sow\nstatus: open\nafter: rinse\ncreated: 2030-01-01\n---\n');
});

// ---------------------------------------------------------------- actions

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

async function app(files: Record<string, string>) {
  const archive = await gzip(buildTar(Object.entries(files).map(([slug, fm]) => ({ path: `test/tasks/${slug}.md`, content: `---\ntype: task\ntitle: ${slug}\n${fm}\n---\n` }))));
  const { fn, calls } = mockFetch([
    ({ url }) => url.startsWith('/api/snapshot') ? new Response(archive as BodyInit, { headers: { 'Content-Type': 'application/gzip', 'X-Vault-Repo': 'o/r', 'X-Vault-Ref': 'main', 'X-Vault-Sha': 'a'.repeat(40) } }) : undefined,
    ({ url, body }) => url === '/api/commit' || url === '/api/write' ? jsonRes({ commit: 'b'.repeat(40),
      files: (body.changes ?? [body]).map((c: { path: string; content?: null }) => ({ path: c.path, sha: c.content === null ? null : 'c'.repeat(40) })) }) : undefined,
  ]);
  vi.stubGlobal('fetch', fn);
  vi.stubGlobal('localStorage', { getItem: () => null });
  const store = await import('../src/store');
  const actions = await import('../src/lib/actions');
  store.setAfterWriteRefresh(null);
  await store.refresh();
  const items = () => store.getState().snap!.items;
  return { store, actions, items, find: (slug: string) => get(items(), slug), writes: () => calls.filter((c) => c.method === 'POST') };
}

it('merges and repoints in one commit', async () => {
  const { actions, items, find, writes } = await app({ a: 'status: open', b: 'status: open', c: 'status: open\nafter: a', other: 'status: open' });
  expect(await actions.mergeTask(find('a'), find('b'))).toBe(true);
  expect(writes()).toHaveLength(1);
  const { changes } = writes()[0].body;
  expect(changes.map((c: { path: string }) => c.path)).toEqual(['tasks/b.md', 'tasks/a.md', 'tasks/c.md']);
  expect(changes[2].fm.after).toBe('b');
  expect(changes[2].sha).toMatch(/^[0-9a-f]{40}$/);
  expect(stepBefore(items(), find('c'))).toBe(find('b'));
});

it('clears the link of a target merged with the step before it', async () => {
  const { actions, find, writes } = await app({ a: 'status: open', b: 'status: open\nafter: a' });
  await actions.mergeTask(find('a'), find('b'));
  expect(writes()[0].body.changes[0].fm.after).toBeNull();
  expect(find('b').fm).not.toHaveProperty('after');
});

it('shows a task again when it could not be saved', async () => {
  const { store, actions, find } = await app({ a: 'status: today', b: 'status: open' });
  const [a, b] = [find('a'), find('b')];
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
  const ticks = [actions.doneTask(a), actions.doneTask(find('a')), store.patchItem(b.path, { title: 'Other' }, 'rename')];
  expect(find('b').fm.title).toBe('Other');
  await Promise.all(ticks);
  expect(find('a')).toEqual(a);
  expect(find('b')).toEqual(b);
  await store.createItem('tasks/c.md', { type: 'task', title: 'New', status: 'open' }, '', 'add');
  expect(store.pathTaken('tasks/c.md')).toBe(false);
});

it('names the unlocked steps once the task is done', async () => {
  const { store, actions, find } = await app({ a: 'status: today', b: 'status: open\nafter: a', c: 'status: open\nafter: b', d: 'status: open\nafter: b' });
  await actions.doneTask(find('a'));
  await actions.doneTask(find('b'));
  await actions.doneTask(find('c'));
  expect(store.getState().toasts.map((t) => [t.text, t.link?.href])).toEqual([['Next: “b”.', '#/tasks/b'], ['Next: “c”, “d”.', '#/tasks/b']]);
});

it('sets and clears the predecessor, and refuses a loop', async () => {
  const { actions, find, writes } = await app({ a: 'status: open', b: 'status: open\nafter: a' });
  expect(await actions.setTaskAfter(find('a'), 'b')).toBe(false);
  expect(writes()).toHaveLength(0);
  await actions.setTaskAfter(find('b'), null);
  expect(find('b').fm).not.toHaveProperty('after');
  expect(await actions.setTaskAfter(find('a'), 'b')).toBe(true);
  expect(writes().map((w) => w.body.fm.after)).toEqual([null, 'b']);
});

it('leaves followers free when the step before them is deleted', async () => {
  const { actions, items, find, writes } = await app({ a: 'status: open', b: 'status: open\nafter: a' });
  expect(isBlocked(items(), find('b'))).toBe(true);
  await actions.deleteTask(find('a'));
  expect(writes()[0].body.changes).toHaveLength(1);
  expect(isBlocked(items(), find('b'))).toBe(false);
});

it('treats a pinned step as one of today’s, blocked or not, and still announces it when it unlocks', () => {
  const items = [task('first'), task('second', 'first', { pinned: true, proposed: today })];
  expect(isBlocked(items, items[1])).toBe(true);
  expect(todayTasks(items, today)).toEqual([items[1]]);
  expect(proposedTasks(items, today)).toEqual([]);
  expect(unlockedBy(items, items[0], donePatch(items[0].fm, today, today + 'T10:00'), today)).toEqual([items[1]]);
});
