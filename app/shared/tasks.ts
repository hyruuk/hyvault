// Task lifecycle (AGENTS.md "Life of a task") and the filters the views use.
// Pure functions over frontmatter; `today` is always passed in.

import { addDays, datePart, dayOfWeek, daysBetween, daysInMonth, DOW, isDate, nextDow, ymd } from './dates';
import type { Frontmatter, FrontmatterPatch } from './frontmatter';
import type { Item } from './types';
import type { Words } from './words';

export type TaskStatus = 'open' | 'today' | 'waiting' | 'scheduled' | 'done' | 'dropped';

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : v == null ? undefined : String(v));

export function slugOf(path: string): string {
  return path.replace(/^.*\//, '').replace(/\.md$/, '');
}

// ---------------------------------------------------------------- recurrence

function dowIndex(name: string): number {
  const i = DOW.indexOf(name as (typeof DOW)[number]);
  if (i < 0) throw new Error(`unknown day: ${name}`);
  return i;
}

function nthDowOfMonth(year: number, month1: number, which: 'first' | 'last', dow: number): string {
  if (which === 'first') {
    const first = ymd(year, month1, 1);
    const delta = (dow - dayOfWeek(first) + 7) % 7;
    return addDays(first, delta);
  }
  const last = ymd(year, month1, daysInMonth(year, month1));
  const delta = (dayOfWeek(last) - dow + 7) % 7;
  return addDays(last, -delta);
}

function nextMonth(year: number, month1: number): [number, number] {
  return month1 === 12 ? [year + 1, 1] : [year, month1 + 1];
}

/**
 * Next occurrence of a recurrence rule strictly after `after`.
 * Rules: daily | weekdays | weekly:<dow> | monthly:<n> | monthly:first-<dow> |
 * monthly:last-<dow> | yearly:MM-DD | every:<n>d. Days that do not exist in a
 * month (monthly:31, yearly:02-29) fall on the month's last day.
 */
export function nextOccurrence(rule: string, after: string): string {
  const r = rule.trim();
  if (r === 'daily') return addDays(after, 1);
  if (r === 'weekdays') {
    let d = addDays(after, 1);
    while (dayOfWeek(d) === 0 || dayOfWeek(d) === 6) d = addDays(d, 1);
    return d;
  }
  let m: RegExpMatchArray | null;
  if ((m = r.match(/^weekly:([a-z]{3})$/))) return nextDow(after, dowIndex(m[1]));
  if ((m = r.match(/^every:(\d+)d$/))) return addDays(after, Math.max(1, Number(m[1])));
  const [y, mo] = after.split('-').map(Number);
  if ((m = r.match(/^monthly:(\d{1,2})$/))) {
    const n = Number(m[1]);
    let [yy, mm] = [y, mo];
    for (let i = 0; i < 3; i++) {
      const cand = ymd(yy, mm, Math.min(n, daysInMonth(yy, mm)));
      if (cand > after) return cand;
      [yy, mm] = nextMonth(yy, mm);
    }
  }
  if ((m = r.match(/^monthly:(first|last)-([a-z]{3})$/))) {
    const which = m[1] as 'first' | 'last';
    const dow = dowIndex(m[2]);
    let [yy, mm] = [y, mo];
    for (let i = 0; i < 3; i++) {
      const cand = nthDowOfMonth(yy, mm, which, dow);
      if (cand > after) return cand;
      [yy, mm] = nextMonth(yy, mm);
    }
  }
  if ((m = r.match(/^yearly:(\d{2})-(\d{2})$/))) {
    const [mm, dd] = [Number(m[1]), Number(m[2])];
    for (let yy = y; yy <= y + 1; yy++) {
      const cand = ymd(yy, mm, Math.min(dd, daysInMonth(yy, mm)));
      if (cand > after) return cand;
    }
  }
  throw new Error(`unknown recurrence: ${rule}`);
}

// ---------------------------------------------------------------- lifecycle
// Each helper returns a frontmatter patch (null deletes a key). `now` is the
// local date-time 'YYYY-MM-DDTHH:MM' written to `updated`.

export function pickPatch(today: string, now: string): FrontmatterPatch {
  return { status: 'today', picked: today, updated: now };
}

/** Pinned to Today: one of today's tasks every day, whatever its status, until it is resolved. */
export function pinPatch(now: string): FrontmatterPatch {
  return { pinned: true, updated: now };
}

export function unpinPatch(now: string): FrontmatterPatch {
  return { pinned: null, updated: now };
}

export function donePatch(fm: Frontmatter, today: string, now: string): FrontmatterPatch {
  const rule = str(fm.recurrence);
  if (rule) {
    return {
      status: 'scheduled',
      done: today,
      scheduled: nextOccurrence(rule, today),
      proposed: null,
      picked: null,
      updated: now,
    };
  }
  return { status: 'done', done: today, pinned: null, updated: now };
}

/** "plus tard": hidden until `date`. */
export function laterPatch(date: string, now: string): FrontmatterPatch {
  return { status: 'scheduled', scheduled: date, proposed: null, picked: null, updated: now };
}

export function dropPatch(today: string, now: string): FrontmatterPatch {
  return { status: 'dropped', dropped: today, proposed: null, picked: null, pinned: null, updated: now };
}

/** Back from the compost (or from done) to the backlog. */
export function revivePatch(now: string): FrontmatterPatch {
  return { status: 'open', dropped: null, scheduled: null, updated: now };
}

/** « Garder »: the task is confirmed as it is; only `updated` moves (it leaves the weekly review). */
export function keepPatch(now: string): FrontmatterPatch {
  return { updated: now };
}

export function waitingPatch(who: string, followUp: string | undefined, now: string): FrontmatterPatch {
  return { status: 'waiting', waiting_on: who, follow_up: followUp || null, picked: null, updated: now };
}

/**
 * Back to the backlog without dropping (e.g. "pas aujourd'hui"). A task
 * still waiting on someone (`waiting_on` set) goes back to `waiting`. The pin
 * goes too: it would bring the task straight back.
 */
export function unpickPatch(now: string, fm: Frontmatter = {}): FrontmatterPatch {
  return { status: str(fm.waiting_on) ? 'waiting' : 'open', picked: null, pinned: null, updated: now };
}

// ---------------------------------------------------------------- filters

export const isTask = (it: Item) => it.type === 'task';
export const needsReview = (it: Item) => it.fm.review === 'obsidian' && it.fm.status === 'open';

export const statusOf = (it: Item): string => str(it.fm.status) ?? 'open';

export function isHiddenScheduled(it: Item, today: string): boolean {
  const s = str(it.fm.scheduled);
  return statusOf(it) === 'scheduled' && !!s && s > today;
}

export const isPinned = (it: Item) => it.fm.pinned === true;

/** One of today's tasks: picked, or pinned and open, waiting or scheduled for a date that has come. */
export function isTodayTask(it: Item, today: string): boolean {
  const st = statusOf(it);
  return st === 'today' || (isPinned(it) && !needsReview(it) && ['open', 'waiting', 'scheduled'].includes(st) && !isHiddenScheduled(it, today));
}

/** In the backlog: open, or scheduled for a date that has come (pinned ones are in today's tasks). */
export function isBacklog(it: Item, today: string): boolean {
  if (isTodayTask(it, today)) return false;
  const st = statusOf(it);
  return (st === 'open' && !needsReview(it)) || (st === 'scheduled' && !isHiddenScheduled(it, today));
}

export const isDropped = (it: Item) => statusOf(it) === 'dropped';

/** Today's tasks: pinned first, then by priority, date picked and title. */
export function todayTasks(items: Item[], today: string): Item[] {
  const prio = (it: Item) => (it.fm.priority === 'high' ? 0 : it.fm.priority === 'low' ? 2 : 1);
  return items
    .filter((it) => isTask(it) && isTodayTask(it, today))
    .sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || prio(a) - prio(b) || String(a.fm.picked ?? '').localeCompare(String(b.fm.picked ?? '')) || titleOf(a).localeCompare(titleOf(b)));
}

/** Tasks finished today (recurring ones are already rescheduled). */
export function doneToday(items: Item[], today: string): Item[] {
  return items.filter((it) => isTask(it) && str(it.fm.done) === today && (statusOf(it) === 'done' || statusOf(it) === 'scheduled'));
}

/**
 * Proposed for today: `proposed: today` on the task, or named in today's
 * morning brief, and not already today, done or dropped.
 */
export function proposedTasks(items: Item[], today: string, briefSlugs: string[] = []): Item[] {
  const named = new Set(briefSlugs);
  return items.filter((it) => {
    if (!isTask(it) || needsReview(it)) return false;
    const st = statusOf(it);
    if (isTodayTask(it, today) || st === 'done' || st === 'dropped') return false;
    if (isHiddenScheduled(it, today)) return false;
    return str(it.fm.proposed) === today || named.has(slugOf(it.path));
  });
}

/** Date the task was last touched: `updated`, else `created`. */
export function touchedOn(it: Item): string | undefined {
  const u = str(it.fm.updated) ?? str(it.fm.created);
  return u && isDate(u) ? datePart(u) : undefined;
}

export function ageDays(it: Item, today: string): number | undefined {
  const t = touchedOn(it);
  return t === undefined ? undefined : Math.max(0, daysBetween(t, today));
}

/** Waiting for a decision: untouched for a while, or since its deadline went by. “Keep” touches it. */
export function isStale(it: Item, today: string, staleAfterDays = 30): boolean {
  const a = ageDays(it, today);
  const due = str(it.fm.due);
  const gone = isDate(due) && datePart(due) < today && datePart(touchedOn(it) ?? due) <= datePart(due);
  return !needsReview(it) && !isPinned(it) && ((a !== undefined && a >= staleAfterDays) || gone) && (statusOf(it) === 'open' || statusOf(it) === 'waiting');
}

/** `weekly_review.stale_after_days` of config.yaml (a positive number), else 30. */
export function staleAfterDays(config: unknown): number {
  const wr = config && typeof config === 'object' ? (config as Record<string, unknown>).weekly_review : undefined;
  const v = wr && typeof wr === 'object' ? (wr as Record<string, unknown>).stale_after_days : undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 30;
}

/**
 * « À trier »: open or waiting tasks untouched (`updated`, else `created`)
 * for at least `days` days, or since their deadline went by; oldest first (then by title).
 */
export function staleTasks(items: Item[], today: string, days = 30): Item[] {
  return items
    .filter((it) => isTask(it) && isStale(it, today, days))
    .sort((a, b) => String(touchedOn(a)).localeCompare(String(touchedOn(b))) || titleOf(a).localeCompare(titleOf(b), 'en'));
}

/** Tasks another one can be merged into: open, waiting, today, scheduled. */
export const isMergeTarget = (it: Item) => isTask(it) && !needsReview(it) && ['open', 'waiting', 'today', 'scheduled'].includes(statusOf(it));

const tagsOf = (fm: Frontmatter): string[] => (Array.isArray(fm.tags) ? fm.tags.map(String) : typeof fm.tags === 'string' && fm.tags ? [fm.tags] : []);

/**
 * What changes on the target when `source` is merged into it.
 * The source's body goes at the end under a heading with its title;
 * tags are the union (target's first); `due` is the earliest of the two;
 * a pin is kept; `updated` is now. Only changed keys are in the patch.
 */
export function mergeTaskResult(source: Item, target: Item, now: string, words: Words): { fm: FrontmatterPatch; body: string } {
  const fm: FrontmatterPatch = { updated: now };
  const tt = tagsOf(target.fm);
  const tags = [...tt, ...tagsOf(source.fm).filter((t) => !tt.includes(t))];
  if (tags.length > tt.length) fm.tags = tags;
  const sd = str(source.fm.due);
  const td = str(target.fm.due);
  if (sd && isDate(sd) && (!td || !isDate(td) || datePart(sd) < datePart(td))) fm.due = sd;
  const rank: Record<string, number> = { low: 0, normal: 1, high: 2 };
  const sp = str(source.fm.priority);
  const tp = str(target.fm.priority) || 'normal';
  if (sp && sp in rank && rank[sp] > (rank[tp] ?? 1)) fm.priority = sp;
  if (isPinned(source) && !isPinned(target)) fm.pinned = true;
  const heading = `## ${words.merged(titleOf(source))}`;
  const text = source.body.trim();
  const section = text ? `${heading}\n\n${text}` : heading;
  const head = target.body.replace(/\s+$/, '');
  return { fm, body: `${head ? head + '\n\n' : ''}${section}\n` };
}

const PAST_DAY =/\b(?:tomorrow|today|tonight|this (?:morning|evening|afternoon)|demain|ce soir|ce matin|cet apr[eè]s-midi)\b|aujourd['’]hui/i;

/**
 * The title points to a day that is past: « check Eye tracking for
 * tomorrow » written days ago. Words like tomorrow/demain/today/ce soir, and
 * `created` at least 2 days before `today`. Such tasks are offered for the
 * compost, quietly.
 */
export function pointsToPastDay(it: Item, today: string): boolean {
  const created = str(it.fm.created);
  if (!created || !isDate(created) || daysBetween(datePart(created), today) < 2) return false;
  return PAST_DAY.test(titleOf(it));
}

/** Soft age, e.g. "depuis 5 semaines". */
export function ageLabel(days: number | undefined): string {
  if (days === undefined) return '';
  if (days <= 0) return "since today";
  if (days === 1) return 'since yesterday';
  if (days < 14) return `for ${days} days`;
  if (days < 60) return `for ${Math.round(days / 7)} weeks`;
  if (days < 365) return `for ${Math.round(days / 30)} months`;
  return days < 730 ? 'for over a year' : `for ${Math.floor(days / 365)} years`;
}

export function titleOf(it: Item): string {
  return str(it.fm.title) ?? str(it.fm.subject) ?? slugOf(it.path);
}

export interface AgendaEntry {
  date: string;
  /** HH:MM for watches with a time */
  time?: string;
  kind: 'due' | 'follow_up' | 'watch';
  title: string;
  path: string;
}

/** Dated things in [today, today + days]: task deadlines, follow-ups, active watches. */
export function upcoming(items: Item[], today: string, days = 7): AgendaEntry[] {
  const end = addDays(today, days);
  const inRange = (d: string | undefined): d is string => !!d && isDate(d) && datePart(d) >= today && datePart(d) <= end;
  const out: AgendaEntry[] = [];
  for (const it of items) {
    if (isTask(it)) {
      const st = statusOf(it);
      if (st === 'done' || st === 'dropped') continue;
      const due = str(it.fm.due);
      if (inRange(due)) out.push({ date: datePart(due), kind: 'due', title: titleOf(it), path: it.path });
      const fu = str(it.fm.follow_up);
      if (st === 'waiting' && inRange(fu)) out.push({ date: datePart(fu), kind: 'follow_up', title: titleOf(it), path: it.path });
    } else if (it.type === 'watch' && str(it.fm.status) === 'active') {
      const nr = str(it.fm.next_run);
      if (inRange(nr)) {
        const time = nr.length >= 16 ? nr.slice(11, 16) : undefined;
        out.push({ date: datePart(nr), time, kind: 'watch', title: titleOf(it), path: it.path });
      }
    }
  }
  return out.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')) || a.title.localeCompare(b.title));
}


// Match the Projects screen, including scheduled recurrences with a prior done date.
export function openByProject(tasks: Item[]) {
  const groups = new Map<string, Item[]>();
  for (const task of tasks) {
    const key = task.fm.project;
    if (task.type !== 'task' || typeof key !== 'string' || needsReview(task) ||
        ['done','dropped'].includes(statusOf(task))) continue;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(task);
  }
  return groups;
}
