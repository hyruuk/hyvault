import { expect, it } from 'vitest';
import type { Item } from '../shared/types';
import { projectHills, ridge } from '../src/lib/progress';

function project(id: string, status = 'active'): Item {
  return { type: 'project', path: `projects/${id}.md`, fm: { status }, sha: '', body: '' };
}

function task(done: string, status = 'done'): Item {
  return { type: 'task', path: `tasks/${done}.md`, fm: { status, done, project: 'a' }, sha: '', body: '' };
}

it('keeps quiet projects visible and counts only recent completions on active projects', () => {
  const items = [project('b'), project('a'), project('c', 'paused'), project('d', 'permanent'), task('2026-12-18'),
    task('2026-12-19', 'scheduled'), task('2026-12-20', 'dropped'), task('2027-01-01'), task('2027-01-02')];
  const hills = projectHills(items, '2027-01-01');
  expect(hills.map((h) => h.tasks.length)).toEqual([2, 0]);
  expect(hills[0].y).toBeLessThan(hills[1].y);
  for (const h of hills) expect(ridge(hills)).toContain(`${h.x} ${h.y}`);
  expect(ridge([])).not.toContain('NaN');
});
