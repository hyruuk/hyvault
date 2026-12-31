// The less common ways out for an old task, behind “…” in “À trier”:
// delete it for good (after a small confirm) or merge it into another task.

import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isMergeTarget, statusOf, titleOf, touchedOn } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { deleteTask, mergeTask } from '../lib/actions';
import { projectsBySlug, projectTitle, taskHref } from '../lib/data';
import { fold } from '../lib/search';
import { toast, useStore } from '../store';
import { shortTitle } from '../lib/text';

const escape = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key !== 'Escape') return;
  e.preventDefault();
  e.stopPropagation();
  fn();
};

/** Delete, or merge with another task */
export function MoreActions({ title, onPick, onCancel }: { title: string; onPick: (p: 'delete' | 'merge') => void; onCancel: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => ref.current?.querySelector<HTMLElement>('button')?.focus(), []);
  return (
    <div class="task-panel triage-more" role="group" aria-label={`More actions for “${title}”`} ref={ref} onKeyDown={escape(onCancel)}>
      <div class="chips">
        <button type="button" class="chip" onClick={() => onPick('delete')}>
          Delete…
        </button>
        <button type="button" class="chip" onClick={() => onPick('merge')}>
          Merge with…
        </button>
      </div>
    </div>
  );
}

/** “Supprimer pour de bon ?” — the focus starts on “Annuler”; Échap cancels. */
export function DeleteConfirm({ task, onDone, onCancel }: { task: Item; onDone: () => void; onCancel: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => cancel.current?.focus(), []);
  const id = `del-${task.path.replace(/\W/g, '-')}`;
  return (
    <div class="task-panel triage-confirm" role="alertdialog" aria-modal="false" aria-labelledby={id} onKeyDown={escape(onCancel)}>
      <p id={id}>Delete permanently? Compost keeps the task recoverable.</p>
      <div class="form-actions">
        <button
          type="button"
          class="btn btn-sm"
          onClick={async () => {
            onDone();
            if (await deleteTask(task)) toast(`“${shortTitle(titleOf(task))}” deleted.`);
          }}
        >
          Delete
        </button>
        <button type="button" ref={cancel} class="btn btn-quiet btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

const MAX_SHOWN = 6;

/** Tasks to merge into, best first: those matching every word typed; with nothing typed, the same project first, then the most recently touched. */
export function mergeCandidates(source: Item, items: Item[], query: string): Item[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const pool = items.filter((t) => isMergeTarget(t) && t.path !== source.path);
  const same = (t: Item) => Number((t.fm.project ?? '') !== (source.fm.project ?? '') || !source.fm.project);
  const recent = (a: Item, b: Item) => String(touchedOn(b) ?? '').localeCompare(String(touchedOn(a) ?? ''));
  if (!words.length) return pool.sort((a, b) => same(a) - same(b) || recent(a, b));
  return pool.filter((t) => words.every((w) => fold(titleOf(t)).includes(w))).sort((a, b) => same(a) - same(b) || recent(a, b));
}

/** Pick the task to keep, then confirm. Enter takes the first match; ↓/↑ move in the list; Échap goes back. */
export function MergePicker({ source, onDone, onCancel }: { source: Item; onDone: () => void; onCancel: () => void }) {
  const items = useStore().snap!.items;
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<Item | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);
  const projects = useMemo(() => projectsBySlug(items), [items]);
  const found = useMemo(() => mergeCandidates(source, items, query), [items, query, source.path]);
  const shown = found.slice(0, MAX_SHOWN);
  const title = titleOf(source);
  const id = `merge-${source.path.replace(/\W/g, '-')}`;

  useLayoutEffect(() => input.current?.focus(), []);
  useLayoutEffect(() => {
    if (target) confirmBtn.current?.focus();
  }, [target]);

  const back = () => {
    if (!target) return onCancel();
    setTarget(null);
    setTimeout(() => input.current?.focus());
  };
  const move = (e: KeyboardEvent) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? at + 1 : at - 1;
      if (next < 0) input.current?.focus();
      else buttons[Math.min(next, buttons.length - 1)]?.focus();
    }
  };

  return (
    <div class="task-panel triage-merge" role="group" aria-labelledby={id} onKeyDown={escape(back)}>
      {!target ? (
        <>
          <label class="field triage-merge-field">
            <span id={id}>Merge “{shortTitle(title, 60)}” with…</span>
            <input
              ref={input}
              class="input input-sm"
              type="search"
              placeholder="Search tasks"
              value={query}
              aria-controls={`${id}-list`}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (shown[0]) setTarget(shown[0]);
                } else move(e);
              }}
            />
          </label>
          {shown.length ? (
            <ul class="merge-list" id={`${id}-list`} ref={list} onKeyDown={move} aria-label="Tasks">
              {shown.map((t) => {
                const meta = [projectTitle(projects, t.fm.project), statusOf(t) === 'waiting' ? 'waiting' : statusOf(t) === 'today' ? 'today' : statusOf(t) === 'scheduled' ? 'later' : ''].filter(Boolean).join(' · ');
                return (
                  <li key={t.path}>
                    <button type="button" class="merge-option" onClick={() => setTarget(t)}>
                      <span class="merge-title">{titleOf(t)}</span>
                      {meta && <span class="merge-meta">{meta}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p class="muted small" role="status">
              No matching tasks.
            </p>
          )}
          <div class="form-actions">
            <button type="button" class="btn btn-quiet btn-sm" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <p id={id}>
            “{shortTitle(title, 60)}” will be merged into “{shortTitle(titleOf(target), 60)}” with its text and tags, then removed.
          </p>
          <div class="form-actions">
            <button
              type="button"
              ref={confirmBtn}
              class="btn btn-accent btn-sm"
              onClick={async () => {
                const into = target;
                onDone();
                if (await mergeTask(source, into)) toast(`Merged into “${shortTitle(titleOf(into))}”.`, 6000, { href: taskHref(into), label: 'open' });
              }}
            >
              Merge
            </button>
            <button type="button" class="btn btn-quiet btn-sm" onClick={back}>
              Choose another
            </button>
          </div>
        </>
      )}
    </div>
  );
}
