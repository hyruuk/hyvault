import { addDays, datePart, isDate } from '../../shared/dates';
import { slugOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { byType } from './data';
import { sunRise } from './format';

/** One visible completion per task. Recurring tasks only store the latest date. */
export function projectHills(items: Item[], today: string) {
  const start = addDays(today, -13);
  const projects = byType(items, 'project')
    .filter((p) => p.fm.status === 'active')
    .sort((a, b) => a.path.localeCompare(b.path));
  const completed = byType(items, 'task').filter(({ fm }) =>
    (fm.status === 'done' || fm.status === 'scheduled') &&
    isDate(fm.done) && datePart(fm.done) >= start && datePart(fm.done) <= today,
  ).sort((a, b) => String(b.fm.done).localeCompare(String(a.fm.done)));
  return projects.map((project, i) => {
    const tasks = completed.filter((t) => t.fm.project === slugOf(project.path));
    const x = (i + 0.5) * 720 / projects.length;
    const y = 94 - 48 * sunRise(tasks.length);
    return { project, tasks, x, y };
  });
}

/** Let neighbouring hills share a saddle so the skyline stays continuous. */
export function ridge(hills: ReturnType<typeof projectHills>): string {
  if (!hills.length) return 'M0 105 Q85 107 164 91 T327 82 C413 95 444 70 519 88 S660 71 720 68 V145 H0Z';
  const span = 720 / hills.length;
  const points = [{ x: 0, y: 99 }];
  hills.forEach(({ x, y }, i) => {
    points.push({ x, y });
    const next = hills[i + 1];
    const saddle = next ? Math.max(y, next.y) + 7 + 3 * Math.sin(i * 2) : 103;
    points.push({ x: x + span / 2, y: saddle });
  });
  let path = 'M0 99';
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const bend = span * (0.23 + 0.05 * Math.sin(i));
    path += ` C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x} ${b.y}`;
  }
  return path + ' V145 H0Z';
}
