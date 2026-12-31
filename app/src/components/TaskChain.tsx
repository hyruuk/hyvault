// The chain of a task in its sheet: the steps in order, and the choice of the
// step that comes before.

import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { afterOf, chainStart, chainStep, isBlocked, isFinished, stepsAfter, wouldLoop } from '../../shared/chains';
import { isHiddenScheduled, isMergeTarget, slugOf, statusOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { setTaskAfter } from '../lib/actions';
import { byType, projectsBySlug, projectTitle, taskHref } from '../lib/data';
import { relDay } from '../lib/format';

type StepState = 'done' | 'current' | 'coming';

function stateOf(items: Item[], t: Item): StepState {
  if (isFinished(t)) return 'done';
  // a step picked for today is under way, whatever comes before it
  return isBlocked(items, t) && statusOf(t) !== 'today' ? 'coming' : 'current';
}

/** The whole chain, first step first. A fork opens one indented list per branch. */
export function ChainSteps({ task, items, today }: { task: Item; items: Item[]; today: string }) {
  const start = chainStart(items, task);
  const at = chainStep(items, task);
  if (!start || !at) return null;
  return (
    <section class="chain-block" aria-labelledby="chain-title">
      <h3 id="chain-title" class="chain-title">
        Step {at.step} of {at.total}
      </h3>
      <Line from={start} task={task} items={items} today={today} />
    </section>
  );
}

function Line({ from, task, items, today }: { from: Item; task: Item; items: Item[]; today: string }) {
  const line = [from];
  let next = stepsAfter(items, from);
  while (next.length === 1) {
    line.push(next[0]);
    next = stepsAfter(items, next[0]);
  }
  return (
    <ol class="chain">
      {line.map((t, i) => {
        const state = stateOf(items, t);
        const label = state === 'current' ? (isHiddenScheduled(t, today) ? `returns ${relDay(String(t.fm.scheduled), today)}` : statusOf(t) === 'waiting' ? 'waiting' : 'now') : state;
        return (
          <li key={t.path} value={chainStep(items, t)?.step} class={`chain-step is-${state}`}>
            {t.path === task.path ? (
              <strong aria-current="true">{titleOf(t)}</strong>
            ) : (
              <a class="task-link" href={taskHref(t)}>
                {titleOf(t)}
              </a>
            )}
            <span class="chain-state"> · {label}</span>
            {i === line.length - 1 && next.length > 1 && (
              <ul class="chain-forks" aria-label={`After “${titleOf(t)}”`}>
                {next.map((n) => (
                  <li key={n.path}>
                    <Line from={n} task={task} items={items} today={today} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** “Comes after…”: set or clear the step before. Tasks that would close a loop are not offered. */
export function AfterPicker({ task, items }: { task: Item; items: Item[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div>
      <button type="button" ref={button} class="btn btn-quiet btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        Comes after…
      </button>
      {open && <AfterForm task={task} items={items} onClose={close} />}
    </div>
  );
}

function AfterForm({ task, items, onClose }: { task: Item; items: Item[]; onClose: () => void }) {
  const current = afterOf(task) ?? '';
  const [value, setValue] = useState(current);
  const [notice, setNotice] = useState('');
  const select = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => select.current?.focus(), []);
  const projects = projectsBySlug(items);
  const tasks = byType(items, 'task');
  const offered = tasks
    .filter((t) => slugOf(t.path) !== current && isMergeTarget(t) && !wouldLoop(items, task, slugOf(t.path)))
    .sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'en'));
  const same = offered.filter((t) => task.fm.project && t.fm.project === task.fm.project);
  const others = offered.filter((t) => !same.includes(t));
  const now = tasks.find((t) => slugOf(t.path) === current);
  return (
    <form
      class="task-panel chain-form"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (value !== current) {
          if (value && wouldLoop(items, task, value)) return setNotice('That task already comes after this one.');
          setTaskAfter(task, value || null);
        }
        onClose();
      }}
    >
      <label class="field">
        <span>Comes after</span>
        <select ref={select} class="input input-sm" value={value} onChange={(e) => (setValue(e.currentTarget.value), setNotice(''))}>
          <option value="">Nothing</option>
          {current && <option value={current}>{now ? titleOf(now) : `${current} (no longer there)`}</option>}
          {same.length > 0 && (
            <optgroup label="Same project">
              {same.map((t) => (
                <option key={t.path} value={slugOf(t.path)}>
                  {titleOf(t)}
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Other tasks">
              {others.map((t) => (
                <option key={t.path} value={slugOf(t.path)}>
                  {[titleOf(t), projectTitle(projects, t.fm.project)].filter(Boolean).join(' · ')}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <div class="form-actions">
        <button class="btn btn-sm">OK</button>
        <button type="button" class="btn btn-quiet btn-sm" onClick={onClose}>
          Cancel
        </button>
        <span class="muted small" role="status">
          {notice}
        </span>
      </div>
    </form>
  );
}
