import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { chainOrder, isBlocked, restsInChain } from '../../shared/chains';
import { isBacklog, isDropped, isHiddenScheduled, isTodayTask, needsReview, slugOf, staleAfterDays, staleTasks, statusOf, titleOf, touchedOn } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { TaskDetail } from '../components/TaskDetail';
import { TaskRow } from '../components/TaskRow';
import { Disclosure, Empty, PageHeader } from '../components/ui';
import { addTask } from '../lib/actions';
import { byType, projectOptions, projectRank, projectsBySlug } from '../lib/data';
import { plural } from '../lib/format';
import { back } from '../nav';
import { clock, useStore } from '../store';

/** Tasks shown when a reserve is opened; “voir les autres” shows the rest. */
const RESERVE_FIRST = 5;

interface Group {
  slug: string;
  title: string;
  /** see projectRank */
  rank: number;
  today: Item[];
  waiting: Item[];
  backlog: Item[];
  /** steps whose predecessor is not finished */
  next: Item[];
}

const byTitle = (a: Item, b: Item) => titleOf(a).localeCompare(titleOf(b), 'en');
const recentFirst = (a: Item, b: Item) => String(touchedOn(b) ?? '').localeCompare(String(touchedOn(a) ?? '')) || byTitle(a, b);

export function Tasks({ sub = '' }: { sub?: string }) {
  const s = useStore();
  const items = s.snap!.items;
  const today = clock().date;
  const projects = projectsBySlug(items);
  const allTasks = byType(items, 'task');
  const imports = allTasks.filter(needsReview).sort((a, b) => a.path.localeCompare(b.path));
  const tasks = allTasks.filter((t) => !needsReview(t));
  // “À trier”: old open/waiting tasks, shown there only (not again in their project)
  const staleDays = staleAfterDays(s.snap!.config);
  const stale = staleTasks(tasks, today, staleDays).filter((t) => !restsInChain(items, t, today, staleDays));
  const inTriage = new Set(stale.map((t) => t.path));

  const groups = new Map<string, Group>();
  const groupOf = (t: Item): Group => {
    const slug = typeof t.fm.project === 'string' ? t.fm.project : '';
    let g = groups.get(slug);
    if (!g) {
      const p = projects.get(slug);
      g = { slug, title: p ? titleOf(p) : slug || 'No project', rank: p ? projectRank(p.fm.status) : 0, today: [], waiting: [], backlog: [], next: [] };
      groups.set(slug, g);
    }
    return g;
  };
  for (const t of tasks) {
    if (inTriage.has(t.path)) continue;
    const st = statusOf(t);
    if (isTodayTask(t, today)) groupOf(t).today.push(t);
    else if (st === 'waiting') groupOf(t).waiting.push(t);
    else if (isBacklog(t, today)) groupOf(t)[isBlocked(items, t) ? 'next' : 'backlog'].push(t);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => a.rank - b.rank || Number(a.slug === '') - Number(b.slug === '') || a.title.localeCompare(b.title, 'en'),
  );
  const later = tasks.filter((t) => isHiddenScheduled(t, today)).sort((a, b) => String(a.fm.scheduled).localeCompare(String(b.fm.scheduled)));
  const compost = tasks.filter(isDropped).sort((a, b) => String(b.fm.dropped ?? '').localeCompare(String(a.fm.dropped ?? '')));
  const slug = safeDecode(sub);
  const detail = slug ? items.find((i) => i.type === 'task' && slugOf(i.path) === slug) : undefined;
  useEffect(() => {
    if (detail) document.title = `${titleOf(detail)} · hyvault`;
  }, [detail?.path]);

  return (
    <>
      <PageHeader title="Tasks" lead="Grouped by project. Open a backlog to see its tasks." />
      <AddTask projects={[...projects.values()].filter((p) => projectRank(p.fm.status) < 2)} />
      {detail && <TaskDetail key={detail.path} task={detail} items={items} today={today} onClose={() => back('#/tasks')} />}
      {slug && !detail && s.snap && <p class="notice notice-soft">This task was moved or deleted elsewhere.</p>}

      {imports.length > 0 && <Triage key="obsidian" obsidian tasks={imports} today={today} projects={projects} />}
      {stale.length > 0 && <Triage tasks={stale} today={today} projects={projects} />}

      {ordered.length === 0 && !imports.length && stale.length === 0 && <Empty>No active tasks.</Empty>}
      {ordered.map((g) => (
        <section class="group" key={g.slug} aria-labelledby={`g-${g.slug || 'none'}`}>
          <h2 class="group-title" id={`g-${g.slug || 'none'}`}>
            {g.title}
            {g.rank === 2 && <span class="group-note"> · paused</span>}
          </h2>
          {(g.today.length > 0 || g.waiting.length > 0) && (
            <ul class="tasks">
              {g.today.sort(byTitle).map((t) => (
                <TaskRow key={t.path} task={t} variant="today" today={today} badge="today" />
              ))}
              {g.waiting.sort(byTitle).map((t) => (
                <TaskRow key={t.path} task={t} variant="waiting" today={today} />
              ))}
            </ul>
          )}
          {g.backlog.length > 0 && (
            <Disclosure label={`Backlog · ${plural(g.backlog.length, 'task', 'tasks')}`}>
              <Reserve tasks={g.backlog.sort(recentFirst)} today={today} />
            </Disclosure>
          )}
          {g.next.length > 0 && (
            <Disclosure label="Coming next">
              <ul class="tasks">
                {g.next.sort(chainOrder(items)).map((t) => (
                  <TaskRow key={t.path} task={t} variant="next" today={today} />
                ))}
              </ul>
            </Disclosure>
          )}
        </section>
      ))}

      {(later.length > 0 || compost.length > 0) && (
        <section class="group group-quiet" aria-label="Later and compost">
          {later.length > 0 && (
            <Disclosure label={`Later · ${plural(later.length, 'task', 'tasks')}`}>
              <ul class="tasks">
                {later.map((t) => (
                  <TaskRow key={t.path} task={t} variant="later" today={today} projectTitle={projects.get(String(t.fm.project ?? '')) ? titleOf(projects.get(String(t.fm.project))!) : undefined} />
                ))}
              </ul>
            </Disclosure>
          )}
          {compost.length > 0 && (
            <Disclosure label="Compost">
              <p class="muted small compost-note">Set aside for now. Restore any task when you need it.</p>
              <ul class="tasks">
                {compost.map((t) => (
                  <TaskRow key={t.path} task={t} variant="compost" today={today} />
                ))}
              </ul>
            </Disclosure>
          )}
        </section>
      )}
    </>
  );
}

/**
 * “À trier”: old tasks, oldest first, five then “voir les autres”. No
 * count; each row says how long it has been there. A row that leaves (kept, later, compost, deleted, merged,
 * done) hands the focus to the next one, or to the page title when none is left.
 */
function Triage({ tasks, today, projects, obsidian = false }: { obsidian?: boolean; tasks: Item[]; today: string; projects: Map<string, Item> }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const leaving = useRef<number | null>(null);
  const id = obsidian ? 'g-obsidian-review' : 'g-triage';
  const shown = obsidian || all ? tasks : tasks.slice(0, RESERVE_FIRST);
  const paths = tasks.map((t) => t.path).join('\n');
  useLayoutEffect(() => {
    const at = leaving.current;
    if (at === null) return;
    // wait until the row is really gone (an optimistic change may come a tick later)
    const rows = list.current?.querySelectorAll<HTMLElement>('.task-link');
    leaving.current = null;
    const next = rows?.[Math.min(at, rows.length - 1)];
    if (next) next.focus();
    else focusQuietly(document.querySelector<HTMLElement>('main h1'));
  }, [paths]);
  // the last row left: the section goes, the focus goes to the page title
  useEffect(
    () => () => {
      if (leaving.current !== null) setTimeout(() => focusQuietly(document.querySelector<HTMLElement>('main h1')));
    },
    [],
  );
  return (
    <section class="group triage" aria-labelledby={id}>
      <h2 class="group-title" id={id}>
        {obsidian ? `Obsidian review · ${tasks.length}` : 'Review'}
      </h2>
      <p class="triage-note">{obsidian
        ? 'Open a title for context or use Ask to discuss it without leaving review. Decisions save automatically.'
        : 'These have been waiting. Do them, postpone them, or let them go.'}</p>
      <ul class="tasks" ref={list}>
        {shown.map((t, i) => {
          const p = typeof t.fm.project === 'string' ? projects.get(t.fm.project) : undefined;
          return <TaskRow key={t.path} task={t} variant="triage" today={today} projectTitle={p ? titleOf(p) : undefined} onGone={() => (leaving.current = i)} />;
        })}
      </ul>
      {!obsidian && tasks.length > RESERVE_FIRST && (
        <button type="button" class="link-btn reserve-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : 'Show all'}
        </button>
      )}
    </section>
  );
}

function focusQuietly(el: HTMLElement | null) {
  if (!el) return;
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus();
}

/** A reserve shows five tasks (most recently touched first), then “voir les autres”. */
function Reserve({ tasks, today }: { tasks: Item[]; today: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? tasks : tasks.slice(0, RESERVE_FIRST);
  return (
    <>
      <ul class="tasks">
        {shown.map((t) => (
          <TaskRow key={t.path} task={t} variant="backlog" today={today} />
        ))}
      </ul>
      {tasks.length > RESERVE_FIRST && (
        <button type="button" class="link-btn reserve-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : tasks.length - RESERVE_FIRST === 1 ? 'Show one more' : `Show ${tasks.length - RESERVE_FIRST} more`}
        </button>
      )}
    </>
  );
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function AddTask({ projects }: { projects: Item[] }) {
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('');
  const [due, setDue] = useState('');
  const [more, setMore] = useState(false);
  return (
    <form
      class="add-task"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        addTask(title, project || undefined, due || undefined);
        setTitle('');
        setDue('');
      }}
    >
      <label class="sr-only" for="new-task">
        New task
      </label>
      <div class="add-task-row">
        <input id="new-task" class="input" placeholder="Add a task…" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} onFocus={() => setMore(true)} />
        <button class="btn btn-accent" disabled={!title.trim()}>
          Add
        </button>
      </div>
      {(more || title) && (
        <div class="add-task-more">
          <label class="field-inline">
            <span>Project</span>
            <select class="input input-sm" value={project} onChange={(e) => setProject((e.target as HTMLSelectElement).value)}>
              <option value="">No project</option>
              {projectOptions(projects).map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label class="field-inline">
            <span>Due</span>
            <input class="input input-sm" type="date" value={due} onInput={(e) => setDue((e.target as HTMLInputElement).value)} />
          </label>
        </div>
      )}
    </form>
  );
}
