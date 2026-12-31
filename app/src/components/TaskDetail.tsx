// One task in a side sheet (`#/tasks/<slug>`): its fields in plain words,
// its age (shown only here), its text, and the actions its status allows.

import { useEffect, useRef, useState } from 'preact/hooks';
import { isBlocked, restsInChain } from '../../shared/chains';
import { ageDays, ageLabel, isHiddenScheduled, isPinned, isStale, isTodayTask, needsReview, staleAfterDays, statusOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { doneTask, dropTask, keepTask, laterTask, pickTask, pinTask, reviveTask, tickStep, unpinTask } from '../lib/actions';
import { getState, toast } from '../store';
import { shortTitle } from '../lib/text';
import { fileHref, linkResolver, projectsBySlug, projectTitle } from '../lib/data';
import { fullDate, relDay } from '../lib/format';
import { Editor, OpenFiles, useEditor } from './Workspace';
import { Backlinks } from './Backlinks';
import { AskFile } from './AskFile';
import { AfterPicker, ChainSteps } from './TaskChain';
import { LaterPanel, recurrenceLabel } from './TaskRow';
import { Icon, Markdown } from './ui';

const STATUS: Record<string, string> = { open: 'in backlog', today: 'today', waiting: 'waiting', scheduled: 'later', done: 'done', dropped: 'in compost' };

export function TaskDetail({ task, items, today, onClose }: { task: Item; items: Item[]; today: string; onClose: () => void }) {
  const { editing, edit } = useEditor(task);
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);
  const askButton = useRef<HTMLButtonElement>(null);
  const [later, setLater] = useState(false);
  const st = statusOf(task);
  const fm = task.fm as Record<string, unknown>;
  const s = (k: string) => (typeof fm[k] === 'string' ? (fm[k] as string) : undefined);
  const projectFile = projectsBySlug(items).get(String(fm.project));
  const project = projectTitle(projectsBySlug(items), fm.project);
  const days = ageDays(task, today);
  const title = titleOf(task);
  const hidden = isHiddenScheduled(task, today);
  const inToday = isTodayTask(task, today);
  const staleDays = staleAfterDays(getState().snap?.config);
  const stale = needsReview(task) || (isStale(task, today, staleDays) && !restsInChain(items, task, today, staleDays));

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // closing it (not only removing it) gives the focus back to where it was
    return () => d?.open && d.close();
  }, []);

  const lines: string[] = [];
  if (s('created')) lines.push(`Created ${fullDate(s('created')!, today)}`);
  if (days !== undefined) lines.push(days === 0 ? 'Updated today' : `Unchanged ${ageLabel(days)}`);
  if (s('due')) lines.push(`Due ${relDay(s('due')!, today)}`);
  if (s('waiting_on')) lines.push(`Waiting for ${s('waiting_on')}${s('follow_up') ? `, follow up ${relDay(s('follow_up')!, today)}` : ''}`);
  if (hidden && s('scheduled')) lines.push(`Returns ${relDay(s('scheduled')!, today)}`);
  if (s('recurrence')) lines.push(cap(recurrenceLabel(s('recurrence')!)));
  if (fm.priority === 'high') lines.push('High priority');
  if (isPinned(task) && st !== 'done' && st !== 'dropped') lines.push('Pinned to Today');
  if (st === 'done' && s('done')) lines.push(`Completed ${fullDate(s('done')!, today)}`);
  const tags = Array.isArray(fm.tags) ? (fm.tags as unknown[]).map(String) : [];

  const act = (fn: () => unknown) => () => {
    fn();
    onClose();
  };

  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-labelledby="task-detail-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div class="sheet-inner">
        <div class="sheet-nav"><a href="#/today">Today</a><OpenFiles /></div>
        <div class="sheet-top">
          <p class="eyebrow">{projectFile ? <a href={fileHref(projectFile)}>{project}</a> : project}{project && ' · '}{needsReview(task) ? 'Obsidian review' : inToday ? STATUS.today : st === 'open' && isBlocked(items, task) ? 'coming next' : STATUS[st] ?? st}</p>
          <button type="button" class="btn btn-quiet btn-icon" onClick={onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <h2 id="task-detail-title" class="sheet-title">
          {title}
        </h2>
        {lines.length > 0 && (
          <ul class="sheet-facts">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        {tags.length > 0 && (
          <p class="sheet-tags">
            {tags.map((t) => (
              <span class="tag tag-static" key={t}>
                #{t}
              </span>
            ))}
          </p>
        )}
        <ChainSteps task={task} items={items} today={today} />
        {editing ? <Editor item={task} /> : task.body.trim() && <Markdown text={task.body} path={task.path} resolve={linkResolver(items, task)} class="sheet-body" onStep={st === 'done' || st === 'dropped' ? undefined : (i, done) => void tickStep(task, i, done)} />}
        <div class="sheet-actions">
          {!editing && <button type="button" class="btn btn-sm" onClick={edit}>Edit description</button>}
          <button type="button" ref={askButton} class="btn btn-sm" aria-expanded={asking} onClick={() => {
            setLater(false);
            setAsking(!asking);
          }}>Ask</button>
          {!inToday && (st === 'open' || st === 'waiting' || (st === 'scheduled' && !hidden)) && (
            <button type="button" class="btn btn-accent btn-sm" onClick={act(() => pickTask(task))}>
              Today
            </button>
          )}
          {(st === 'today' || st === 'open' || st === 'waiting' || (st === 'scheduled' && !hidden)) && (
            <button type="button" class="btn btn-sm" onClick={act(() => doneTask(task))}>
              <Icon name="check" size={14} /> Done
            </button>
          )}
          {stale && (
            <button
              type="button"
              class="btn btn-sm"
              title="Keep this task and remove it from review"
              onClick={act(async () => {
                if (await keepTask(task)) toast(`“${shortTitle(title)}” kept.`);
              })}
            >
              Keep
            </button>
          )}
          {st !== 'done' && st !== 'dropped' && (
            <button type="button" class="btn btn-quiet btn-sm" aria-expanded={later} onClick={() => { setAsking(false); setLater(!later); }}>
              Later
            </button>
          )}
          {st !== 'done' && st !== 'dropped' && (
            <button type="button" class="btn btn-quiet btn-sm" title={isPinned(task) ? 'Stop keeping this task in Today' : 'Keep this task in Today until it’s resolved'} onClick={act(() => (isPinned(task) ? unpinTask(task) : pinTask(task)))}>
              {isPinned(task) ? 'Unpin' : 'Pin to Today'}
            </button>
          )}
          {(hidden || st === 'dropped' || st === 'done') && (
            <button type="button" class="btn btn-sm" onClick={act(() => reviveTask(task))}>
              Restore
            </button>
          )}
          {st !== 'dropped' && st !== 'done' && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={act(() => dropTask(task))}>
              Compost
            </button>
          )}
        </div>
        {!editing && st !== 'done' && st !== 'dropped' && <AfterPicker task={task} items={items} />}
        {!editing && <Backlinks item={task} items={items} />}
        {asking && <AskFile item={task} onClose={() => { setAsking(false); askButton.current?.focus(); }} />}
        {later && <LaterPanel today={today} onPick={(d) => (laterTask(task, d), onClose())} onCancel={() => setLater(false)} />}
      </div>
    </dialog>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
