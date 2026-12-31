import { expect, it } from 'vitest';
import type { Item } from '../shared/types';
import { searchVault } from '../src/lib/everything';

const make = (path: string, type: string, title: string, body = '', fm = {}): Item => ({ path, type, fm: { title, ...fm }, body, sha: '' });
const items = [
  make('notes/permanent/Bees.md', 'note', 'Bees', 'They sleep in the café garden.', { kind: 'permanent' }),
  make('tasks/water.md', 'task', 'Water the garden', '', { status: 'open' }),
  make('tasks/old.md', 'task', 'Water the garden in spring', '', { status: 'done' }),
  make('projects/house.md', 'project', 'House', '', { summary: 'Rooms and the garden' }),
  make('briefs/20300101-morning.md', 'brief', 'Morning', 'Garden today'),
  make('archive/tasks/2029/older.md', 'task', 'Garden wall', '', { status: 'done' }),
];
const found = (q: string, type?: Parameters<typeof searchVault>[2]) => searchVault(items, q, type).map((h) => h.item.path);

it('finds everything that says it, accents or not, with what is alive first', () => {
  expect(found('cafe')).toEqual(['notes/permanent/Bees.md']);
  expect(found('garden')).toHaveLength(6);
  expect(found('garden')[0]).toBe('tasks/water.md');
  expect(found('water garden')).toEqual(['tasks/water.md', 'tasks/old.md']);
  expect(found('nothing')).toEqual([]);
});

it('keeps to one kind of file', () => {
  expect(found('garden', 'project')).toEqual(['projects/house.md']);
  expect(found('garden', 'other')).toEqual(['briefs/20300101-morning.md']);
});
