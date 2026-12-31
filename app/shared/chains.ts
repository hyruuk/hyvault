// Task chains: `after: <slug>` names the task that must be finished first.
// Several tasks may name the same one, so a chain is a tree. Blocked, current
// and step numbers are computed here and never stored.

import { datePart, daysBetween, isDate } from './dates';
import { applyPatch, type FrontmatterPatch } from './frontmatter';
import { isBacklog, isTask, isTodayTask, slugOf, statusOf, titleOf } from './tasks';
import type { Item } from './types';

/** The slug in `after`; anything but a non-empty string counts as none. */
export function afterOf(it: Item): string | undefined {
  return typeof it.fm.after === 'string' ? it.fm.after.trim() || undefined : undefined;
}

/** Done, or a recurring task that was completed at least once. */
export const isFinished = (it: Item) => statusOf(it) === 'done' || (!!it.fm.recurrence && !!it.fm.done);

interface Chains {
  tasks: Map<string, Item>;
  /** links that count: the predecessor exists, neither end is dropped, no cycle */
  before: Map<Item, Item>;
  next: Map<Item, Item[]>;
  steps: Map<Item, { step: number; total: number }>;
  /** position when every chain is read from its first step */
  order: Map<Item, number>;
}

const taskMap = (items: Item[]) => new Map(items.filter((it) => isTask(it) && !it.path.startsWith('archive/')).map((it) => [slugOf(it.path), it]));

/** Follow the stored links from `slug`: is one of `targets` met on the way? */
function reaches(tasks: Map<string, Item>, slug: string | undefined, targets: string[]): boolean {
  const seen = new Set<string>();
  for (let at = slug; at !== undefined && !seen.has(at); ) {
    if (targets.includes(at)) return true;
    seen.add(at);
    const it = tasks.get(at);
    at = it && afterOf(it);
  }
  return false;
}

function build(items: Item[]): Chains {
  const c: Chains = { tasks: taskMap(items), before: new Map(), next: new Map(), steps: new Map(), order: new Map() };
  for (const [slug, it] of c.tasks) {
    const after = afterOf(it);
    const prev = after === undefined ? undefined : c.tasks.get(after);
    // a link that is part of a cycle is ignored, so nothing stays blocked by it
    if (!prev || statusOf(prev) === 'dropped' || statusOf(it) === 'dropped' || reaches(c.tasks, after, [slug])) continue;
    c.before.set(it, prev);
    c.next.set(prev, [...(c.next.get(prev) ?? []), it]);
  }
  const length = new Map<Item, number>();
  const measure = (it: Item, step: number): number => {
    const next = c.next.get(it) ?? [];
    const rest = Math.max(0, ...next.map((n) => measure(n, step + 1)));
    // the longest branch first, then by title
    next.sort((a, b) => length.get(b)! - length.get(a)! || titleOf(a).localeCompare(titleOf(b), 'en'));
    c.steps.set(it, { step, total: step + rest });
    length.set(it, rest + 1);
    return rest + 1;
  };
  const number = (it: Item) => {
    c.order.set(it, c.order.size);
    c.next.get(it)?.forEach(number);
  };
  const roots = [...c.next.keys()].filter((it) => !c.before.has(it)).sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'en'));
  for (const root of roots) {
    measure(root, 1);
    number(root);
  }
  return c;
}

// one index per snapshot items array (rebuilt when the items change)
const cache = new WeakMap<Item[], Chains>();
function chains(items: Item[]): Chains {
  let c = cache.get(items);
  if (!c) cache.set(items, (c = build(items)));
  return c;
}

/** The task of this snapshot (rows may hold an older object for the same path). */
const own = (c: Chains, t: Item) => c.tasks.get(slugOf(t.path)) ?? t;

/** The step before `t`, if it counts (see `Chains.before`). */
export function stepBefore(items: Item[], t: Item): Item | undefined {
  const c = chains(items);
  return c.before.get(own(c, t));
}

/** The steps `t` unlocks, the longest branch first. */
export function stepsAfter(items: Item[], t: Item): Item[] {
  const c = chains(items);
  return c.next.get(own(c, t)) ?? [];
}

/** Waits for its predecessor. A missing, dropped or circular one does not block. */
export function isBlocked(items: Item[], t: Item): boolean {
  const prev = stepBefore(items, t);
  return !!prev && !isFinished(prev);
}

/**
 * « Step 2 of 5 », or undefined outside a chain. `step` counts from the first
 * task; `total` is the longest line through this task. Tasks unlocked
 * together share a step number, so side tasks never inflate the total.
 */
export function chainStep(items: Item[], t: Item): { step: number; total: number } | undefined {
  const c = chains(items);
  return c.steps.get(own(c, t));
}

/** The first step of the chain `t` belongs to, or undefined outside a chain. */
export function chainStart(items: Item[], t: Item): Item | undefined {
  const c = chains(items);
  let at = own(c, t);
  if (!c.steps.has(at)) return undefined;
  for (let prev = c.before.get(at); prev; prev = c.before.get(at)) at = prev;
  return at;
}

/** Sort for coming steps: chain by chain, each in reading order. */
export function chainOrder(items: Item[]): (a: Item, b: Item) => number {
  const { order } = chains(items);
  return (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0);
}

/**
 * Out of the stale-task review: blocked, or unlocked fewer than `days` days
 * ago (nobody touches a step while it waits, so its own dates look old).
 */
export function restsInChain(items: Item[], t: Item, today: string, days: number): boolean {
  const prev = stepBefore(items, t);
  if (!prev) return false;
  if (!isFinished(prev)) return true;
  return isDate(prev.fm.done) && daysBetween(datePart(prev.fm.done), today) < days;
}

/** The steps that become available when `patch` is applied to `t`; those scheduled for later or waiting on someone are not. */
export function unlockedBy(items: Item[], t: Item, patch: FrontmatterPatch, today: string): Item[] {
  const after = items.map((it) => (it.path === t.path ? { ...it, fm: applyPatch(it.fm, patch) } : it));
  return stepsAfter(items, t).filter((n) => isBlocked(items, n) && !isBlocked(after, n) && (isBacklog(n, today) || isTodayTask(n, today)));
}

/** Would `after: <slug>` on `t` close a loop? Dropped and done steps count, since they can be restored. */
export function wouldLoop(items: Item[], t: Item, slug: string): boolean {
  return reaches(chains(items).tasks, slug, [slugOf(t.path)]);
}

/**
 * « Fusionner »: the new `after` (null = none) of each task whose link changes
 * when `source` goes into `target`. Tasks that came after the source come
 * after the target. Those the target itself waits for cannot, so they take the
 * source's own predecessor, and so does a target that had none or came right
 * after the source.
 */
export function mergeLinks(items: Item[], source: Item, target: Item): Map<string, string | null> {
  const { tasks } = chains(items);
  const from = slugOf(source.path);
  const into = slugOf(target.path);
  const before = afterOf(source);
  const inherited = (slug: string) => (before !== undefined && tasks.has(before) && !reaches(tasks, before, [from, into, slug]) ? before : null);
  const out = new Map<string, string | null>();
  for (const [slug, it] of tasks) {
    if (slug === from) continue;
    const after = afterOf(it);
    if (slug === into) {
      const next = after === from || after === undefined ? inherited(slug) : null;
      if (next !== null || after === from) out.set(it.path, next);
    } else if (after === from) out.set(it.path, reaches(tasks, afterOf(target), [slug]) ? inherited(slug) : into);
  }
  return out;
}
