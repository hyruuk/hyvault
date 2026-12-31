import { wordsOf } from '../shared/words';
import { expect, it } from 'vitest';
import { widgetData } from '../functions/lib/feed';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { applyPatch } from '../shared/frontmatter';
import { ideaFor, scene } from '../shared/scene';
import { donePatch, dropPatch, isBacklog, isStale, isTodayTask, laterPatch, mergeTaskResult, pinPatch, proposedTasks, revivePatch, slugOf, todayTasks, unpickPatch, unpinPatch, waitingPatch } from '../shared/tasks';
import type { Item } from '../shared/types';
import { defaultWidgetSettings as defaults, selectWidgetTitles } from '../shared/widget';
import { projectRank } from '../src/lib/data';
import { buildTar, gzip } from './helpers';

const today = '2030-04-10';
const now = '2030-04-10T09:00';
const task = (slug: string, fm: Item['fm'] = {}): Item => ({ path: `tasks/${slug}.md`, type: 'task', fm: { title: slug, status: 'open', ...fm }, body: '', sha: '' });
const pinned = (slug: string, fm: Item['fm'] = {}) => task(slug, { pinned: true, ...fm });
const after = (t: Item, patch: Parameters<typeof applyPatch>[1]): Item => ({ ...t, fm: applyPatch(t.fm, patch) });
const slugs = (items: Item[]) => items.map((t) => slugOf(t.path));

it('treats an unresolved pinned task as one of today’s, whatever its status', () => {
  const items = [pinned('open'), pinned('picked', { status: 'today' }), pinned('waiting', { status: 'waiting' }), pinned('arrived', { status: 'scheduled', scheduled: today }),
    pinned('future', { status: 'scheduled', scheduled: '2030-04-11' }), pinned('done', { status: 'done' }), pinned('dropped', { status: 'dropped' }),
    pinned('review', { review: 'obsidian' }), task('plain'), task('text', { pinned: 'no' })];
  expect(slugs(todayTasks(items, today)).sort()).toEqual(['arrived', 'open', 'picked', 'waiting']);
  expect(slugs(todayTasks(items, '2030-04-11'))).toContain('future');
});

it('sorts pinned tasks first, then in the usual order', () => {
  const items = [task('b', { status: 'today', priority: 'high' }), pinned('d', { priority: 'low' }), task('a', { status: 'today' }), pinned('c')];
  expect(slugs(todayTasks(items, today))).toEqual(['c', 'd', 'b', 'a']);
});

it('keeps pinned tasks out of suggestions, the backlog and the review of old tasks', () => {
  const old = { created: '2030-01-05', proposed: today };
  expect(slugs(proposedTasks([pinned('a', old), pinned('b'), task('c', old)], today, ['b']))).toEqual(['c']);
  expect([pinned('a'), pinned('b', { status: 'scheduled', scheduled: today }), task('c')].map((t) => isBacklog(t, today))).toEqual([false, false, true]);
  expect([pinned('a', old), task('c', old)].map((t) => isStale(t, today))).toEqual([false, true]);
});

it('brings a task back as soon as its deadline has gone by, until something is decided', () => {
  const gone = (fm: Record<string, unknown>) => isStale(task('a', { created: '2030-04-01', ...fm }), '2030-04-11');
  expect(gone({ due: '2030-04-10' })).toBe(true);
  expect(gone({ due: '2030-04-11' })).toBe(false);
  expect(gone({ due: '2030-04-10', updated: '2030-04-11T09:00' })).toBe(false); // kept
  expect(gone({ due: '2030-04-10', status: 'done' })).toBe(false);
  expect(gone({ due: '2030-04-10', status: 'scheduled', scheduled: '2030-05-01' })).toBe(false);
  expect(gone({ due: '2030-04-10', pinned: true })).toBe(false);
});

it('unpins to the normal state, and “not today” unpins too', () => {
  const t = after(task('a'), pinPatch(now));
  expect(isTodayTask(t, today)).toBe(true);
  expect(after(t, unpinPatch(now)).fm).toEqual({ title: 'a', status: 'open', updated: now });
  const picked = after(pinned('b', { status: 'today', picked: today, waiting_on: 'the shop' }), unpickPatch(now, { waiting_on: 'the shop' }));
  expect(picked.fm).toMatchObject({ status: 'waiting' });
  expect(picked.fm).not.toHaveProperty('pinned');
  expect(isTodayTask(picked, today)).toBe(false);
});

it('clears the pin when resolved, but keeps it for a recurrence, a later date or a wait', () => {
  const once = pinned('a');
  for (const patch of [donePatch(once.fm, today, now), dropPatch(today, now)]) {
    const resolved = after(once, patch);
    expect(resolved.fm).not.toHaveProperty('pinned');
    expect(isTodayTask(after(resolved, revivePatch(now)), today)).toBe(false);
  }
  const weekly = pinned('b', { recurrence: 'every:7d' });
  for (const t of [after(weekly, donePatch(weekly.fm, today, now)), after(once, laterPatch('2030-04-17', now))]) {
    expect(isTodayTask(t, today)).toBe(false);
    expect(isTodayTask(t, '2030-04-17')).toBe(true);
  }
  expect(isTodayTask(after(once, waitingPatch('the shop', undefined, now)), today)).toBe(true);
});

it('keeps the pin of a merged task', () => {
  expect(mergeTaskResult(pinned('a'), task('b'), now, wordsOf('en')).fm).toEqual({ pinned: true, updated: now });
  expect(mergeTaskResult(task('a'), pinned('b'), now, wordsOf('en')).fm).toEqual({ updated: now });
});

it('sends pinned tasks to the phone without changing its own order or privacy', async () => {
  const items = [task('a', { status: 'today' }), pinned('b'), pinned('c', { private: true })];
  expect(selectWidgetTitles(items, defaults, today)).toEqual(['b', 'a']);
  expect(selectWidgetTitles(items, { ...defaults, pinned: ['a'] }, today)).toEqual(['a', 'b']);
  // the raw files never mention the word the feed first looks for
  const file = (path: string, content: string) => ({ path: `repo/${path}`, content });
  const archive = await gzip(buildTar([file('tasks/kiln.md', '---\ntype: task\ntitle: Fire the kiln\nstatus: waiting\npinned: true\n---\n'),
    file('tasks/glaze.md', '---\ntype: task\ntitle: Mix the glaze\nstatus: open\n---\n'), file(WIDGET_PATH, JSON.stringify({ ...defaults, view: 'week' }))]));
  expect((await widgetData(archive, today)).titles).toEqual(['Fire the kiln']);
});

it('counts pinned tasks as today’s in the landscapes', () => {
  const project: Item = { path: 'projects/shore.md', type: 'project', fm: { status: 'active' }, body: '', sha: '' };
  const orbits = (t: Item) => scene([project, t], { ...defaults, view: 'orbits' }, today);
  expect(orbits(pinned('a', { project: 'shore' }))).toEqual(orbits(task('a', { project: 'shore', status: 'today' })));
  expect(orbits(pinned('a', { project: 'shore' }))).not.toEqual(orbits(task('a', { project: 'shore' })));
  const notes: Item[] = ['a', 'b'].map((n) => ({ path: `notes/${n}.md`, type: 'note', fm: n === 'b' ? { project: 'shore' } : {}, body: '', sha: '' }));
  expect(ideaFor([...notes, pinned('a', { project: 'shore' })], today)?.path).toBe('notes/b.md');
});

it('ranks side projects between active and paused ones, and leaves them out of the landscapes', () => {
  expect(['active', 'permanent', 'side', 'paused', 'done'].map(projectRank)).toEqual([0, 0, 1, 2, 2]);
  const side: Item = { path: 'projects/kites.md', type: 'project', fm: { status: 'side' }, body: '', sha: '' };
  for (const view of ['zen', 'garden', 'orbits'] as const) {
    expect(scene([side, task('a', { project: 'kites' })], { ...defaults, view }, today)).toEqual(scene([], { ...defaults, view }, today));
  }
});
