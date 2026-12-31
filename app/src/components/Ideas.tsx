// What the phone's widget shows under today's tasks, on the page: the
// assistant's reminders, what is due, what matters, what could be done.

import { useMemo } from 'preact/hooks';
import { isTask } from '../../shared/tasks';
import { stickyGroups, stickyLines, type StickyGroup } from '../../shared/sticky';
import type { Item } from '../../shared/types';
import { defaultWidgetSettings } from '../../shared/widget';
import { fileHref } from '../lib/data';
import { TaskRow } from './TaskRow';
import { Section } from './ui';

export function Ideas({ items, today, shown, titleOfProject }: { items: Item[]; today: string; shown: Item[]; titleOfProject: (t: Item) => string | undefined }) {
  const lines = useMemo(() => {
    const seen = new Set(shown.map((it) => it.path));
    return stickyLines(items, { ...defaultWidgetSettings, sticky: true }, today).filter((l) => !l.item || !seen.has(l.item.path));
  }, [items, today, shown.map((it) => it.path).join()]);
  if (!lines.length) return null;
  return (
    <Section title={shown.length ? 'And also' : 'Ideas for today'} id="ideas">
      {(Object.keys(stickyGroups) as StickyGroup[]).map((group) => {
        const rows = lines.filter((l) => l.group === group);
        return rows.length > 0 && (
          <div class="idea-group" key={group}>
            <h3>{stickyGroups[group]}</h3>
            <ul class="tasks">
              {rows.map((l, i) => l.item && isTask(l.item) && group !== 'note'
                ? <TaskRow key={l.item.path} task={l.item} variant="proposed" today={today} projectTitle={titleOfProject(l.item)} />
                : <li key={i} class="task idea-note">{l.item ? <a class="task-link" href={fileHref(l.item)}>{l.text}</a> : l.text}</li>)}
            </ul>
          </div>
        );
      })}
    </Section>
  );
}
