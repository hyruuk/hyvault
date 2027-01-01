// The sticky note of the Android widget: a few things worth remembering, from
// the assistant's own note and from the tasks. The Worker and the dashboard
// call the same pure functions, so line 3 is the same line on both sides.

import { isBlocked } from './chains';
import { addDays, datePart, daysBetween, isDate } from './dates';
import { isContentPath } from './paths';
import { itemRef, lineRef } from './refs';
import { isBacklog, isHiddenScheduled, isPinned, isTask, isTodayTask, needsReview, slugOf, statusOf } from './tasks';
import type { Item } from './types';
import { selectWidgetTasks, visibleOnWidget, type WidgetSettings } from './widget';

export const stickyGroups = { note: 'Reminders', soon: 'Soon', matters: 'Matters', could: 'Could do' } as const;
export type StickyGroup = keyof typeof stickyGroups;

export interface StickyLine {
  group: StickyGroup;
  text: string;
  /** what a tap opens on the dashboard; never sent to the phone */
  item?: Item;
  /** a line of the note that is not a task: where it is written, to put it away once read */
  read?: { path: string; raw: string };
}

const NOTE_LINES = 5;
/** Lines in all, today's tasks not counted. A long list stops being read. */
const TOTAL = 7;
const LIMITS = { soon: 3, matters: 2, could: 2 };
const SOON_DAYS = 7;
const PROPOSED_DAYS = 7;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ------------------------------------------------------ the assistant's note

/** Cheap test on the path: could this file matter to the sticky note of `today`? */
export function isStickySource(path: string, today: string): boolean {
  if (!/^briefs\/[^/.][^/]*\.md$/.test(path)) return false;
  const stamp = path.replace(/-/g, '');
  return stamp.includes(today.replace(/-/g, '')) || stamp === `briefs/${addDays(today, -1).replace(/-/g, '')}sticky.md`;
}

/** The newest `briefs/YYYYMMDD-sticky.md` dated today or yesterday. */
export function stickyBrief(items: Item[], today: string): Item | undefined {
  const day = (it: Item) => datePart(String(it.fm.date));
  return items
    .filter((it) => /^briefs\/\d{8}-sticky\.md$/.test(it.path) && isStickySource(it.path, today) && visibleOnWidget(it) &&
      it.fm.type === 'brief' && it.fm.kind === 'sticky' && isDate(it.fm.date) && [today, addDays(today, -1)].includes(day(it)))
    .sort((a, b) => day(b).localeCompare(day(a)) || b.path.localeCompare(a.path))[0];
}

/** Repository path of a link written in briefs/, null when it points outside the content folders. */
function vaultPath(href: string): string | null {
  let path;
  try { path = decodeURIComponent(href.replace(/[#?].*$/, '')); } catch { return null; }
  const parts = path.startsWith('/') ? [] : ['briefs'];
  for (const part of path.replace(/^\//, '').split('/')) {
    if (part === '..') { if (!parts.pop()) return null; }
    else if (part !== '.') parts.push(part);
  }
  const out = parts.join('/');
  return isContentPath(out) ? out : null;
}

const clean = (text: string) => text.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();

/** At most 100 characters, cut between words. */
export function short(text: string): string {
  const t = clean(text);
  if (t.length <= 100) return t;
  const cut = t.slice(0, 99);
  const at = cut.lastIndexOf(' ');
  return (at > 60 ? cut.slice(0, at) : cut).replace(/[\ud800-\udbff]$/, '').replace(/[\s,;:–—-]+$/, '') + '…';
}

const LINK = /!?\[([^[\]]*)\]\(\s*(?:<([^<>]*)>|([^\s()<>]*))(?:\s+"[^"]*")?\s*\)/g;

/**
 * Plain text of a Markdown line and the vault files it links to. Undefined
 * when a link cannot be checked or something like a path would remain, so
 * that an unusual spelling is left out rather than sent.
 */
function plainLine(source: string): { text: string; links: string[] } | undefined {
  const links: string[] = [];
  let unsafe = false;
  const text = source.slice(0, 1000)
    .replace(LINK, (_, label: string, angled?: string, bare?: string) => {
      const href = (angled ?? bare ?? '').trim();
      if (/^(?:https?|mailto|doi):/i.test(href)) return label;
      const path = vaultPath(href);
      if (path) links.push(path);
      else unsafe = true;
      return label;
    })
    .replace(/<?\b(?:https?:\/\/|mailto:|www\.)[^\s>]*>?/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
    .replace(/(^|\s)([*_])(\S(?:.*?\S)?)\2(?=[\s.,;:!?)]|$)/g, '$1$3')
    .replace(/\\([^\w\s])/g, '$1');
  if (unsafe || /\]\s*[([]|\[\[|:\/\/|\.md\b/i.test(text)) return undefined;
  const line = short(text.replace(/[\s:(–—-]+$/, ''));
  return line ? { text: line, links } : undefined;
}

/** The top-level list lines of a note that are not ticked, with the number of the line where each starts. */
function openLines(body: string): Array<{ raw: string; at: number }> {
  const lines: Array<{ raw: string; at: number }> = [];
  let open = false;
  const shown = body.replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => comment.replace(/[^\n]/g, ''));
  for (const [at, raw] of shown.split(/\r?\n/).entries()) {
    const start = /^ ?[-*+]\s+(?:\[( |x)\]\s+)?(.*)$/i.exec(raw);
    if (start) {
      open = !start[1]?.trim(); // a ticked box is not a reminder
      if (open) lines.push({ raw: start[2], at });
    } else if (open && /^\s+(?![-*+]\s|\d+[.)]\s)\S/.test(raw)) lines[lines.length - 1].raw += ' ' + raw.trim();
    else open = false;
  }
  return lines;
}

/** The first five of them, ready to be checked against the files they link to. */
export function noteLines(brief: Item | undefined): Array<{ text: string; links: string[]; raw: string }> {
  return openLines(brief?.body ?? '').slice(0, NOTE_LINES).flatMap(({ raw }) => {
    const line = plainLine(raw);
    return line ? [{ ...line, raw }] : [];
  });
}

/** The note with that line ticked, which takes it out of the reminders. Undefined when it is no longer there. */
export async function readLine(brief: Item, ref: string): Promise<string | undefined> {
  for (const { raw, at } of openLines(brief.body)) {
    if (await lineRef(brief.path, raw) !== ref) continue;
    const lines = brief.body.split('\n');
    lines[at] = lines[at].replace(/^( ?[-*+]\s+)(?:\[ \]\s+)?/, '$1[x] ');
    return lines.join('\n');
  }
}

/** Cheap test on the text of a task: a finished one counts only if it is part of a chain (loops go through every step). */
export function mayMatter(source: string): boolean {
  const end = source.indexOf('\n---', 3);
  const head = end < 0 ? source : source.slice(0, end);
  return !/^status:\s*['"]?(?:done|dropped)\b/m.test(head) || /^after:/m.test(head);
}

// ----------------------------------------------------------------- the tasks

/** « due Dec 12 »: the same words whether the date is ahead or behind. */
export function dueText(due: string, today: string): string {
  const days = daysBetween(today, due);
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  const [year, month, day] = addDays(due, 0).split('-').map(Number);
  return `due ${MONTHS[month - 1]} ${day}${Math.abs(days) > 180 ? `, ${year}` : ''}`;
}

/** A stable order that mixes projects and first letters. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The `size` tasks of the day: the window moves by its own width, so every task comes up in turn. */
function ofTheDay(tasks: Item[], today: string, size: number): Item[] {
  if (tasks.length <= size) return tasks;
  const order = [...tasks].sort((a, b) => hash(a.path) - hash(b.path) || a.path.localeCompare(b.path));
  const at = (daysBetween('2000-01-01', today) * size) % order.length;
  return [...order.slice(at), ...order.slice(0, at)].slice(0, size);
}

/**
 * The lines under today's tasks. A task appears once, in its first group.
 * `items` may be the whole vault or only what the Worker read.
 */
export function stickyLines(items: Item[], settings: WidgetSettings, today: string): StickyLine[] {
  if (!settings.sticky) return [];
  // a guessed type is not enough: the Worker reads only files that declare it
  const typed = items.filter((it) => it.fm.type === it.type);
  const byPath = new Map(items.map((it) => [it.path, it]));
  const hidden = new Set(settings.hidden);
  const projects = new Map(typed.filter((it) => it.type === 'project' && /^projects\/[^/]+$/.test(it.path)).map((it) => [slugOf(it.path), it]));
  const projectOf = (it: Item) => (typeof it.fm.project === 'string' ? projects.get(it.fm.project) : undefined);
  const allowed = (it: Item) => {
    if (!visibleOnWidget(it)) return false;
    if (!isTask(it)) return !it.path.startsWith('tasks/');
    const project = projectOf(it);
    return it.fm.type === 'task' && /^tasks\/[^/.][^/]*\.md$/.test(it.path) && !['done', 'dropped'].includes(statusOf(it)) &&
      !isHiddenScheduled(it, today) && !hidden.has(slugOf(it.path)) && (!project || visibleOnWidget(project));
  };

  const taken = new Set(selectWidgetTasks(typed, settings, today).map((it) => it.path));
  const out: StickyLine[] = [];
  const note = stickyBrief(items, today);
  for (const { text, links, raw } of noteLines(note)) {
    const linked = links.map((path) => byPath.get(path));
    if (linked.some((it) => !it || !allowed(it) || (isTask(it) && taken.has(it.path)))) continue;
    for (const path of links) taken.add(path);
    out.push({ group: 'note', text, ...(linked[0] ? { item: linked[0] } : {}), ...(linked[0] && isTask(linked[0]) ? {} : { read: { path: note!.path, raw } }) });
  }

  const tasks = typed.filter((it) => isTask(it) && typeof it.fm.title === 'string' && clean(it.fm.title) &&
    allowed(it) && !needsReview(it) && !isBlocked(typed, it));
  /** Fill a group from pools in order of preference; what does not fit is not offered further down. */
  const add = (group: 'soon' | 'matters' | 'could', pools: Item[][], pick = ofTheDay, detail?: (it: Item) => string) => {
    let left = LIMITS[group];
    for (const pool of pools) {
      const fresh = pool.filter((it) => !taken.has(it.path));
      const chosen = pick(fresh, today, Math.min(left, TOTAL - out.length));
      left -= chosen.length;
      for (const it of chosen) out.push({ group, text: short(String(it.fm.title)) + (detail ? ` · ${detail(it)}` : ''), item: it });
      for (const it of fresh) taken.add(it.path);
    }
  };

  const dueOf = (it: Item) => (isDate(it.fm.due) && daysBetween(today, it.fm.due) <= SOON_DAYS ? it.fm.due : undefined);
  const followUp = (it: Item) => (statusOf(it) === 'waiting' && isDate(it.fm.follow_up) && datePart(it.fm.follow_up) <= today ? it.fm.follow_up : undefined);
  const distance = (it: Item) => Math.abs(daysBetween(today, (dueOf(it) ?? followUp(it))!));
  // nearest date first, on either side of today
  add('soon', [tasks.filter((it) => dueOf(it) ?? followUp(it)).sort((a, b) => distance(a) - distance(b) || a.path.localeCompare(b.path))],
    (pool, _, size) => pool.slice(0, size), (it) => (dueOf(it) ? dueText(dueOf(it)!, today) : 'follow up'));

  const running = (it: Item) => ['active', 'permanent'].includes(String(projectOf(it)?.fm.status));
  const free = tasks.filter((it) => !projectOf(it) || running(it));
  add('matters', [free.filter((it) => isPinned(it) && isTodayTask(it, today)),
    free.filter((it) => it.fm.priority === 'high' && statusOf(it) !== 'waiting')]);

  const named = new Set(items.filter((it) => isStickySource(it.path, today) && it.fm.type === 'brief' && it.fm.kind === 'morning' &&
    it.fm.date === today && Array.isArray(it.fm.proposed)).flatMap((it) => it.fm.proposed as unknown[]));
  const proposed = (it: Item) => {
    const ago = isDate(it.fm.proposed) ? daysBetween(it.fm.proposed, today) : -1;
    return named.has(slugOf(it.path)) || (ago >= 0 && ago < PROPOSED_DAYS);
  };
  const could = free.filter((it) => running(it) && isBacklog(it, today));
  add('could', [could.filter(proposed), could]);
  return out;
}

// ------------------------------------------------------------------ the feed

/** Explicit projection for app versions 10 and later: headings and plain text, no item, link or path. */
export function stickyFeed(lines: StickyLine[]) {
  return grouped(lines).map(({ label, lines }) => ({ label, lines: lines.map((l) => l.text) }));
}

/** The same for version 0.14, with what a line can open or tick, and put away (see refs.ts). '' when it does not. */
export async function checkFeed(lines: StickyLine[]) {
  return Promise.all(grouped(lines).map(async ({ label, lines }) => ({
    label, lines: lines.map((l) => l.text), refs: await Promise.all(lines.map((l) => (l.item ? itemRef(l.item) : ''))),
    read: await Promise.all(lines.map((l) => (l.read ? lineRef(l.read.path, l.read.raw) : ''))),
  })));
}

const grouped = (lines: StickyLine[]) => (Object.keys(stickyGroups) as StickyGroup[])
  .map((group) => ({ label: stickyGroups[group] as string, lines: lines.filter((l) => l.group === group) }))
  .filter((g) => g.lines.length);

/**
 * The same content for app versions before 0.10. They show at most three rows of
 * any length, each after a « ○ », and every row opens Today. Today's tasks
 * keep their own rows while they fit; the groups share what remains.
 */
export function stickyRows(titles: string[], lines: StickyLine[]): string[] {
  const groups = stickyFeed(lines).map((g) => [g.label, ...g.lines.map((l) => `–  ${l}`)].join('\n'));
  if (!groups.length) return titles;
  const fit = (rows: string[], max: number) => (rows.length <= max ? rows : [...rows.slice(0, max - 1), rows.slice(max - 1).join('\n○  ')]);
  const tasks = fit(titles, 2);
  return [...tasks, ...fit(groups, 3 - tasks.length)];
}
