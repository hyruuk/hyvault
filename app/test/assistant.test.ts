import { expect, it } from 'vitest';
import { aboutItems, choicesOf, watchLog, watchState } from '../src/lib/data';
import type { Item } from '../shared/types';

const item = (path: string, fm: object, body = ''): Item => ({ path, type: path.split('/')[0].replace(/s$/, ''), fm: fm as Item['fm'], body, sha: 'x' });

it('offers at most five distinct answers, whatever was written', () => {
  expect(choicesOf(item('handoff/a.md', { choices: ['Keep', ' Keep ', '', null, 'Drop', 3] }))).toEqual(['Keep', 'Drop', '3']);
  expect(choicesOf(item('handoff/a.md', { choices: ['a', 'b', 'c', 'd', 'e', 'f'] }))).toHaveLength(5);
  expect(choicesOf(item('handoff/a.md', { choices: 'Keep' }))).toEqual([]);
  expect(choicesOf(item('handoff/a.md', {}))).toEqual([]);
});

it('links the files a message is about and ignores those that are gone', () => {
  const task = item('tasks/seeds.md', {});
  const note = item('notes/fleeting/Bees.md', {});
  const m = item('handoff/a.md', { about: ['tasks/seeds.md', 'tasks/gone.md', 4], task_path: 'tasks/seeds.md', note_path: 'notes/fleeting/Bees.md' });
  expect(aboutItems([task, note], m)).toEqual([task, note]);
});

it('reads the log of a watch, newest first', () => {
  expect(watchLog('What to look for.\n- not a result')).toEqual([]);
  expect(watchLog('Text.\n\n## Log\n- 2030-05-06 — two varieties\n* 2030-05-13T08:00: nothing new\n- by hand')).toEqual([
    { text: 'by hand' },
    { date: '2030-05-13', text: 'nothing new' },
    { date: '2030-05-06', text: 'two varieties' },
  ]);
});

it('says when an active watch left no trace', () => {
  const quiet = (fm: object, today: string) => watchState(item('watches/w.md', fm), today).quiet;
  expect(quiet({ status: 'active', next_run: '2030-05-20T08:00' }, '2030-05-21')).toBe(false);
  expect(quiet({ status: 'active', next_run: '2030-05-20T08:00' }, '2030-05-22')).toBe(true);
  expect(quiet({ status: 'paused', next_run: '2030-05-20T08:00' }, '2030-06-22')).toBe(false);
  expect(quiet({ status: 'active' }, '2030-06-22')).toBe(false);
});
