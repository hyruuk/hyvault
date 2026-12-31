import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { chainStep, stepBefore } from '../../shared/chains';
import { addDays } from '../../shared/dates';
import { ageDays, ageLabel, isPinned, needsReview, pointsToPastDay, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { doneTask, dropTask, keepTask, laterTask, pickTask, pinTask, reviveTask, unpinTask, waitTask } from '../lib/actions';
import { getState, toast } from '../store';
import { shortTitle } from '../lib/text';
import { DeleteConfirm, MergePicker, MoreActions } from './TaskTriage';
import { taskHref } from '../lib/data';
import { laterChoices, relDay } from '../lib/format';
import { AskFile } from './AskFile';
import { Icon } from './ui';

/** `triage`: a row to sort (keep, later, compost, “…” with delete and merge); `next`: a step waiting for the one before it. */
export type TaskVariant = 'today' | 'proposed' | 'backlog' | 'waiting' | 'later' | 'compost' | 'done' | 'triage' | 'next';

const RECURRENCE: Record<string, string> = { daily: 'daily', weekdays: 'weekdays' };
const WEEKDAYS: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

export function recurrenceLabel(r: string): string {
  if (RECURRENCE[r]) return RECURRENCE[r];
  let m;
  if ((m = r.match(/^weekly:(\w+)$/))) return `every ${WEEKDAYS[m[1]] ?? m[1]}`;
  if ((m = r.match(/^monthly:(\d+)$/))) return `day ${m[1]} of the month`;
  if ((m = r.match(/^monthly:(first|last)-(\w+)$/))) return `${m[1] === 'first' ? 'first' : 'last'} ${WEEKDAYS[m[2]] ?? m[2]} of the month`;
  if ((m = r.match(/^yearly:(\d{2})-(\d{2})$/))) return `every year on ${Number(m[1])}/${Number(m[2])}`;
  if ((m = r.match(/^every:(\d+)d$/))) return `every ${m[1]} days`;
  return r;
}

function meta(t: Item, variant: TaskVariant, today: string, projectTitle?: string): string[] {
  const out: string[] = [];
  if (projectTitle) out.push(projectTitle);
  if (t.fm.priority === 'high' && variant !== 'done' && variant !== 'compost') out.push('high priority');
  if (isPinned(t) && variant !== 'done' && variant !== 'compost') out.push('pinned to Today');
  const fm = t.fm as Record<string, string | undefined>;
  if (variant === 'waiting' || fm.status === 'waiting' || (variant === 'today' && fm.waiting_on)) {
    if (fm.waiting_on) out.push(`waiting for ${fm.waiting_on}`);
    if (fm.follow_up) out.push(`follow up ${relDay(fm.follow_up, today)}`);
  }
  if (fm.due && variant !== 'done' && variant !== 'compost') out.push(`due ${relDay(fm.due, today)}`);
  if (variant === 'later' && fm.scheduled) out.push(`returns ${relDay(fm.scheduled, today)}`);
  if (variant === 'triage' && !needsReview(t) && ageDays(t, today)) out.push(`here ${ageLabel(ageDays(t, today))}`);
  if (fm.recurrence && variant !== 'done') out.push(recurrenceLabel(fm.recurrence));
  return out;
}

interface Props {
  task: Item;
  variant: TaskVariant;
  today: string;
  projectTitle?: string;
  /** small label after the title, e.g. "aujourd'hui" in the task list */
  badge?: string;
  /** called just before an action that takes the row out of its list (triage), so the list can move the focus */
  onGone?: () => void;
}

type Panel = 'ask' | 'later' | 'waiting' | 'more' | 'delete' | 'merge';

export function TaskRow({ task, variant, today, projectTitle, badge, onGone }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const laterBtn = useRef<HTMLButtonElement>(null);
  const waitBtn = useRef<HTMLButtonElement>(null);
  const askBtn = useRef<HTMLButtonElement>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const triage = variant === 'triage';
  const hasMenu = variant !== 'proposed' && variant !== 'done' && !triage;
  /** an action that ends the row's stay in “À trier” */
  const gone = (fn: () => unknown) => () => {
    if (triage) onGone?.();
    fn();
  };
  const title = titleOf(task);
  const m = meta(task, variant, today, projectTitle);
  const items = getState().snap?.items ?? [];
  const before = variant === 'next' && stepBefore(items, task);
  if (before) m.unshift(`after “${shortTitle(titleOf(before))}”`);
  const step = chainStep(items, task);
  if (step) m.push(`step ${step.step} of ${step.total}`);
  const canCheck = variant === 'today' || variant === 'proposed' || variant === 'backlog' || variant === 'waiting' || triage;
  const compostHint = variant === 'backlog' && pointsToPastDay(task, today);
  const toggle = (p: Panel) => setPanel(panel === p ? null : p);
  /** close a panel and give the focus back to the button that opened it */
  const close = () => {
    const btn = panel === 'ask' ? askBtn.current : panel === 'later' ? laterBtn.current : panel === 'waiting' ? waitBtn.current : moreBtn.current;
    setPanel(null);
    btn?.focus();
  };

  return (
    <li class={`task task--${variant}${actionsOpen ? ' actions-open' : ''}`}>
      <div class="task-row">
        {canCheck ? (
          <button type="button" class="check" aria-label={`Mark “${title}” as done`} title="Done" onClick={gone(() => doneTask(task))}>
            <Icon name="check" size={14} />
          </button>
        ) : variant === 'done' ? (
          <span class="check is-done" aria-hidden="true">
            <Icon name="check" size={14} />
          </span>
        ) : (
          <span class="dot" aria-hidden="true" />
        )}
        <div class="task-main">
          <span class="task-title">
            {variant === 'done' && <span class="sr-only">Done </span>}
            <a class="task-link" href={taskHref(task)}>
              {title}
            </a>
            {badge && <span class="badge">{badge}</span>}
          </span>
          {(m.length > 0 || compostHint) && (
            <span class="task-meta">
              {m.join(' · ')}
              {compostHint && (
                <button type="button" class="hint-chip" onClick={() => dropTask(task)} title="The title refers to a past date" aria-label={`Move “${title}” to compost`}>
                  compost?
                </button>
              )}
            </span>
          )}
        </div>
        {hasMenu && (
          <button type="button" class="more" aria-expanded={actionsOpen} aria-label={`Actions for “${title}”`} onClick={() => setActionsOpen(!actionsOpen)}>
            <Icon name="more" size={18} />
          </button>
        )}
        <div class="task-actions">
          {variant === 'proposed' && (
            <button type="button" class="btn btn-quiet btn-sm do-today" onClick={() => pickTask(task)}>
              Do today
            </button>
          )}
          {(variant === 'backlog' || variant === 'waiting') && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => pickTask(task)}>
              Today
            </button>
          )}
          {(variant === 'backlog' || variant === 'waiting') && (
            <button type="button" ref={waitBtn} class="btn btn-quiet btn-sm" aria-expanded={panel === 'waiting'} onClick={() => toggle('waiting')}>
              {variant === 'waiting' ? 'Wait…' : 'Waiting…'}
            </button>
          )}
          {triage && (
            <button
              type="button"
              class="btn btn-sm"
              title="Keep this task and remove it from review"
              onClick={gone(async () => {
                if (await keepTask(task)) toast(`“${shortTitle(title)}” kept.`);
              })}
            >
              Keep
            </button>
          )}
          {triage && (
            <button type="button" class="btn btn-quiet btn-sm" ref={askBtn} aria-expanded={panel === 'ask'} onClick={() => toggle('ask')}>
              Ask
            </button>
          )}
          {(variant === 'today' || variant === 'backlog' || variant === 'waiting' || variant === 'next' || triage) && (
            <button type="button" ref={laterBtn} class="btn btn-quiet btn-sm" aria-expanded={panel === 'later'} onClick={() => toggle('later')}>
              Later
            </button>
          )}
          {(variant === 'today' || variant === 'backlog' || variant === 'waiting') && (
            <button type="button" class="btn btn-quiet btn-sm" title={isPinned(task) ? 'Stop keeping this task in Today' : 'Keep this task in Today until it’s resolved'} onClick={() => (isPinned(task) ? unpinTask(task) : pinTask(task))}>
              {isPinned(task) ? 'Unpin' : 'Pin'}
            </button>
          )}
          {(variant === 'today' || variant === 'backlog' || variant === 'waiting' || variant === 'later' || variant === 'next' || triage) && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={gone(() => dropTask(task))}>
              Compost
            </button>
          )}
          {triage && (
            <button
              type="button"
              ref={moreBtn}
              class="btn btn-quiet btn-sm btn-icon triage-more-btn"
              aria-expanded={panel === 'more' || panel === 'delete' || panel === 'merge'}
              aria-label={`More actions for “${title}” (delete or merge)`}
              title="Delete or merge"
              onClick={() => (panel === 'more' || panel === 'delete' || panel === 'merge' ? close() : setPanel('more'))}
            >
              <Icon name="more" size={18} />
            </button>
          )}
          {variant === 'later' && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => reviveTask(task)}>
              Restore
            </button>
          )}
          {variant === 'compost' && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => reviveTask(task)}>
              Restore
            </button>
          )}
        </div>
      </div>
      {panel === 'ask' && <AskFile item={task} onClose={close} />}
      {panel === 'later' && <LaterPanel today={today} onPick={(d) => (setPanel(null), gone(() => laterTask(task, d))())} onCancel={close} />}
      {panel === 'more' && <MoreActions title={title} onPick={setPanel} onCancel={close} />}
      {panel === 'delete' && <DeleteConfirm task={task} onDone={() => (setPanel(null), onGone?.())} onCancel={close} />}
      {panel === 'merge' && <MergePicker source={task} onDone={() => (setPanel(null), onGone?.())} onCancel={close} />}
      {panel === 'waiting' && <WaitingPanel task={task} today={today} onDone={close} />}
    </li>
  );
}

/** Escape closes a panel; the first control takes the focus when it opens (before paint, so a quick key lands in it). */
function usePanel(onCancel: () => void) {
  const ref = useRef<HTMLDivElement & HTMLFormElement>(null);
  useLayoutEffect(() => {
    ref.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
  return { ref, onKeyDown };
}

export function LaterPanel({ today, onPick, onCancel }: { today: string; onPick: (d: string) => void; onCancel: () => void }) {
  const [date, setDate] = useState(addDays(today, 1));
  const p = usePanel(onCancel);
  return (
    <div class="task-panel" role="group" aria-label="Choose when to bring it back" ref={p.ref} onKeyDown={p.onKeyDown}>
      <div class="chips">
        {laterChoices(today).map((c) => (
          <button type="button" class="chip" key={c.date} onClick={() => onPick(c.date)}>
            {c.label}
          </button>
        ))}
      </div>
      <form
        class="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (date > today) onPick(date);
        }}
      >
        <label class="field-inline">
          <span>Date</span>
          <input class="input input-sm" type="date" min={addDays(today, 1)} value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} />
        </label>
        <button class="btn btn-sm">OK</button>
        <button type="button" class="btn btn-quiet btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </form>
    </div>
  );
}

export function WaitingPanel({ task, today, onDone }: { task: Item; today: string; onDone: () => void }) {
  const [who, setWho] = useState(String(task.fm.waiting_on ?? ''));
  const [fu, setFu] = useState(String(task.fm.follow_up ?? addDays(today, 7)));
  const p = usePanel(onDone);
  return (
    <form
      class="task-panel inline-form"
      ref={p.ref}
      onKeyDown={p.onKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        if (!who.trim()) return;
        waitTask(task, who.trim(), fu || undefined);
        onDone();
      }}
    >
      <label class="field-inline">
        <span>Waiting for</span>
        <input class="input input-sm" value={who} placeholder="who?" required onInput={(e) => setWho((e.target as HTMLInputElement).value)} />
      </label>
      <label class="field-inline">
        <span>Follow up</span>
        <input class="input input-sm" type="date" value={fu} onInput={(e) => setFu((e.target as HTMLInputElement).value)} />
      </label>
      <button class="btn btn-sm">OK</button>
      <button type="button" class="btn btn-quiet btn-sm" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}
