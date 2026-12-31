import { expect, it } from 'vitest';
import type { Item } from '../shared/types';
import { projectHills, ridge } from '../src/lib/progress';

function project(id: string, status = 'active'): Item {
  return { type: 'project', path: `projects/${id}.md`, fm: { status }, sha: '', body: '' };
}

function task(done: string, status = 'done'): Item {
  return { type: 'task', path: `tasks/${done}.md`, fm: { status, done, project: 'a' }, sha: '', body: '' };
}

it('keeps quiet projects visible and counts only unfinished tasks on active projects', () => {
  const items = [project('b'), project('a'), project('c', 'paused'), project('d', 'permanent'), project('e', 'side'), task('2026-12-18'),
    task('2026-12-19', 'scheduled'), task('2026-12-20', 'dropped'), task('2027-01-01'), task('2027-01-02'), task('older','open'),task('picked','today'),task('blocked','waiting')];
  const hills = projectHills(items);
  expect(hills.map((h) => h.tasks.length)).toEqual([4, 0]);
  expect(hills[0].tasks.map(t=>t.fm.status)).toEqual(['scheduled','open','today','waiting']);
  expect(hills[0].y).toBeLessThan(hills[1].y);
  for (const h of hills) expect(ridge(hills)).toContain(`${h.x} ${h.y}`);
  expect(ridge([])).not.toContain('NaN');
});
