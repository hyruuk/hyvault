// One day: what was finished, what is planned, and the journal. Reached from a
// day of the pictures on the phone.

import { addDays, isDate } from '../../shared/dates';
import { dayTasks } from '../../shared/points';
import { isHiddenScheduled, isTodayTask, statusOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { TaskRow, type TaskVariant } from '../components/TaskRow';
import { Empty, PageHeader } from '../components/ui';
import { byType, fileHref, projectsBySlug, projectTitle } from '../lib/data';
import { cap, longDate, relDay } from '../lib/format';
import { clock, useStore } from '../store';

const variantOf = (t: Item, today: string): TaskVariant =>
  isTodayTask(t, today) ? 'today' : statusOf(t) === 'waiting' ? 'waiting' : isHiddenScheduled(t, today) ? 'later' : 'backlog';

export function Day({ sub }: { sub: string }) {
  const items = useStore().snap!.items;
  const today = clock().date;
  if (!isDate(sub)) return <Empty>This is not a day.</Empty>;
  const projects = projectsBySlug(items);
  const { done, planned } = dayTasks(byType(items, 'task'), sub);
  const journal = items.find((it) => it.path === `journal/${sub.slice(0, 4)}/${sub}.md`);
  const list = (title: string, tasks: Item[], variant?: TaskVariant) => tasks.length > 0 && (
    <section class="group" aria-label={title}>
      <h2 class="group-title">{title}</h2>
      <ul class="tasks">
        {tasks.map((t) => <TaskRow key={t.path} task={t} variant={variant ?? variantOf(t, today)} today={today} projectTitle={projectTitle(projects, t.fm.project)} />)}
      </ul>
    </section>
  );
  return (
    <>
      <PageHeader title={cap(longDate(sub))} lead={cap(relDay(sub, today))}>
        <a class="btn btn-sm" href={`#/days/${addDays(sub, -1)}`} aria-label="The day before">‹</a>
        <a class="btn btn-sm" href={`#/days/${addDays(sub, 1)}`} aria-label="The day after">›</a>
      </PageHeader>
      {list('Finished', done, 'done')}
      {list('Planned', planned)}
      {journal && <p><a href={fileHref(journal)}>Journal of the day ↗</a></p>}
      {!done.length && !planned.length && !journal && <Empty>Nothing written down for this day.</Empty>}
    </>
  );
}
