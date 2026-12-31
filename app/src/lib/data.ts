import { OWNER_ID, AGENT_ID, AGENT_NAME, CODE_NAME } from '../roles';
// Derived views over the snapshot items.

import { daysBetween, isDate } from '../../shared/dates';
import { slugOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { buildNoteIndex, noteHref, resolveNote, stemOf, wikilinks, withoutCode, type NoteIndex } from './links';
import type { Resolver } from './markdown';
import { fold } from './search';

export const byType = (items: Item[], type: string) => items.filter((i) => i.type === type && !i.path.startsWith('archive/'));

export function projectsBySlug(items: Item[]): Map<string, Item> {
  return new Map(byType(items, 'project').map((p) => [slugOf(p.path), p]));
}

export function projectTitle(projects: Map<string, Item>, slug: unknown): string | undefined {
  if (typeof slug !== 'string' || !slug) return undefined;
  const p = projects.get(slug);
  return p ? titleOf(p) : slug;
}

/** Order of a project's tasks in Tasks: 0 with the active projects, 1 side projects after them, 2 last (paused, finished). */
export const projectRank = (status: unknown): number => (status === 'active' || status === 'permanent' ? 0 : status === 'side' ? 1 : 2);

/**
 * Projects for a picker, by title. Titles that look alike (« Sample
 * Project » and « Sample — Project ») get their slug as a hint.
 */
export function projectOptions(projects: Item[]): Array<{ slug: string; label: string }> {
  const key = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const all = projects.map((p) => ({ slug: slugOf(p.path), title: titleOf(p), k: key(titleOf(p)) }));
  const alike = (a: string, b: string) => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
  return all
    .map((a) => ({ slug: a.slug, label: all.some((b) => b !== a && alike(a.k, b.k)) ? `${a.title} (${a.slug})` : a.title }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

/** The latest brief of a kind (by `date`, then path). */
export function latestBrief(items: Item[], kind = 'morning'): Item | undefined {
  return byType(items, 'brief')
    .filter((b) => b.fm.kind === kind)
    .sort((a, b) => String(b.fm.date ?? '').localeCompare(String(a.fm.date ?? '')) || b.path.localeCompare(a.path))[0];
}

// one note index per snapshot items array (rebuilt when the items change)
let indexCache: { items: Item[]; index: NoteIndex } | null = null;
export function noteIndex(items: Item[]): NoteIndex {
  if (indexCache?.items !== items) indexCache = { items, index: buildNoteIndex(items) };
  return indexCache.index;
}

/** The detail of a task: `#/tasks/<slug>`. */
export const taskHref = (t: Item | string) => `#/tasks/${encodeURIComponent(typeof t === 'string' ? t : slugOf(t.path))}`;

export const fileTitle = (it: Item) => it.type === 'note' ? stemOf(it.path) : titleOf(it);

export function fileHref(it: Item): string {
  if (it.type === 'note') return noteHref(it.path);
  if (it.type === 'task' && it.path.startsWith('tasks/')) return taskHref(it);
  return `#/files/${encodeURIComponent(it.path)}`;
}

const keyOf = (s: string) => s.trim().normalize('NFC').replace(/\.md$/i, '').toLowerCase();

function fileIndex(items: Item[]) {
  const paths = new Map<string, Item>();
  const names = new Map<string, Item | null>();
  for (const item of items) {
    paths.set(keyOf(item.path), item);
    if (item.path.startsWith('archive/')) continue;
    for (const name of new Set([keyOf(stemOf(item.path)), keyOf(fileTitle(item))])) {
      if (!names.has(name)) names.set(name, item);
      else names.set(name, null);
    }
  }
  return { paths, names };
}

let fileCache: { items: Item[]; index: ReturnType<typeof fileIndex> } | undefined;

/** Prefer an explicit path, then a sibling, then a unique vault name. */
export function linkResolver(items: Item[], source?: Item): Resolver {
  if (fileCache?.items !== items) fileCache = { items, index: fileIndex(items) };
  const { paths, names } = fileCache.index;
  const index = noteIndex(items);
  return (target) => {
    const key = keyOf(target);
    const parts = source?.path.split('/').slice(0, -1) ?? [];
    for (const part of key.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    const exact = paths.get(key.replace(/^\//, ''));
    const sibling = paths.get(keyOf(parts.join('/')));
    const named = !key.includes('/') && (resolveNote(index, target) ?? names.get(key));
    const item = !key ? source : exact ?? sibling ?? named;
    if (!item) return { missing: true };
    const href = fileHref(item);
    if (item.type === 'note') return { href, ...(key.includes('/') ? { label: fileTitle(item) } : {}) };
    const quiet = item.fm.status === 'done' || item.fm.status === 'dropped';
    return { href, label: fileTitle(item), quiet };
  };
}

export function* linkedHrefs(items: Item[], source: Item) {
  const resolve = linkResolver(items, source);
  const targets = wikilinks(source.body).filter((l) => !l.embed).map((l) => l.target);
  for (const match of withoutCode(source.body).matchAll(/(?<!!)\[[^\]\n]*\]\(<?([^#)>\n]+?\.md)(?:#[^)>\n]*)?>?\)/gi)) {
    try { targets.push(decodeURIComponent(match[1])); } catch { continue; }
  }
  for (const target of targets) {
    const result = resolve(target);
    if (typeof result === 'object' && result.href && result.href !== fileHref(source)) yield result.href;
  }
}

let backCache: { items: Item[]; byHref: Map<string, Set<Item>> } | undefined;

/** Use the same resolution rules in both directions, including task descriptions. */
export function fileBacklinks(items: Item[], item: Item): Item[] {
  if (backCache?.items !== items) {
    const byHref = new Map<string, Set<Item>>();
    for (const source of items) {
      if (source.path.startsWith('archive/')) continue;
      for (const href of linkedHrefs(items, source)) {
        const sources = byHref.get(href) ?? new Set<Item>();
        sources.add(source);
        byHref.set(href, sources);
      }
    }
    backCache = { items, byHref };
  }
  return [...(backCache.byHref.get(fileHref(item)) ?? [])].sort((a, b) => fileTitle(a).localeCompare(fileTitle(b)));
}

export const incoming = (m: Item) => m.fm.from !== OWNER_ID && (m.fm.to === OWNER_ID || m.fm.to === 'any');

/** Messages addressed to Owner that are still open. */
export function openForOwner(items: Item[]): Item[] {
  return byType(items, 'handoff')
    .filter((m) => m.fm.status === 'open' && incoming(m))
    .sort((a, b) => String(b.fm.created ?? '').localeCompare(String(a.fm.created ?? '')));
}

export const WHO: Record<string, string> = { [OWNER_ID]: 'You', [AGENT_ID]: AGENT_NAME, app: 'the app', action: 'GitHub', any: 'Any vault agent', code: CODE_NAME };
export function who(id: unknown): string {
  const s = String(id ?? '');
  if (WHO[s]) return WHO[s];
  if (s.startsWith('code@')) return `${CODE_NAME} (${s.slice(5)})`;
  return s;
}

export interface Thread {
  root: string;
  messages: Item[];
  subject: string;
  last: string;
  open: boolean;
}

/** Group messages by their reply_to chain; newest thread first. */
export function threads(items: Item[]): Thread[] {
  const msgs = byType(items, 'handoff');
  const byName = new Map(msgs.map((m) => [slugOf(m.path), m]));
  const rootOf = (m: Item): string => {
    let cur = m;
    const seen = new Set<string>();
    while (typeof cur.fm.reply_to === 'string' && byName.has(cur.fm.reply_to) && !seen.has(cur.fm.reply_to)) {
      seen.add(cur.fm.reply_to);
      cur = byName.get(cur.fm.reply_to)!;
    }
    return slugOf(cur.path);
  };
  const groups = new Map<string, Item[]>();
  for (const m of msgs) {
    const r = rootOf(m);
    groups.set(r, [...(groups.get(r) ?? []), m]);
  }
  const created = (m: Item) => String(m.fm.created ?? slugOf(m.path));
  return [...groups.entries()]
    .map(([root, ms]) => {
      ms.sort((a, b) => created(a).localeCompare(created(b)));
      const first = byName.get(root) ?? ms[0];
      return {
        root,
        messages: ms,
        subject: String(first.fm.subject ?? root),
        last: created(ms[ms.length - 1]),
        open: ms.some((m) => m.fm.status === 'open'),
      };
    })
    .sort((a, b) => b.last.localeCompare(a.last));
}

/** Ready answers of a question, for the owner to tap. */
export function choicesOf(m: Item): string[] {
  const list = Array.isArray(m.fm.choices) ? m.fm.choices : [];
  return [...new Set(list.map((c) => String(c ?? '').trim()).filter(Boolean))].slice(0, 5);
}

/** The files a message is about: its `about` list, or the task or note it was sent from. */
export function aboutItems(items: Item[], m: Item): Item[] {
  const paths = [m.fm.about, m.fm.task_path, m.fm.note_path].flat().filter((p) => typeof p === 'string');
  return [...new Set(paths)].flatMap((p) => items.find((i) => i.path === p) ?? []);
}

export interface LogLine {
  date?: string;
  text: string;
}

/** The "## Log" section of a watch, newest first. */
export function watchLog(body: string): LogLine[] {
  const at = body.search(/^##\s+Log\s*$/m);
  if (at < 0) return [];
  return body
    .slice(at)
    .split('\n')
    .slice(1)
    .flatMap((l): LogLine[] => {
      const text = l.trim().match(/^[-*]\s+(.+)$/)?.[1];
      if (!text) return [];
      const dated = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T ]\d{2}:\d{2})?\s*[:—–-]*\s*(.*)$/);
      return [dated ? { date: dated[1], text: dated[2] } : { text }];
    })
    .reverse();
}

export interface WatchState {
  last?: LogLine;
  earlier: LogLine[];
  /** an active watch whose next run went by, more than a day ago, without a trace */
  quiet: boolean;
}

export function watchState(w: Item, today: string): WatchState {
  const [last, ...earlier] = watchLog(w.body);
  const next = typeof w.fm.next_run === 'string' ? w.fm.next_run.slice(0, 10) : '';
  return { last, earlier, quiet: (w.fm.status ?? 'active') === 'active' && isDate(next) && daysBetween(next, today) > 1 };
}

/** A watch's description: the body before "## Log". */
export function watchDescription(body: string): string {
  const at = body.search(/^##\s+Log\s*$/m);
  return (at < 0 ? body : body.slice(0, at)).trim();
}

const PATHY = /[\w-]+\/|\.(?:md|py|json|ya?ml|ts)\b|§/;

/**
 * A watch's description in plain words: its first sentence, without file
 * paths, `code` spans that name files, nor « docs/agent.md §2 » references
 * (those are for Assistant, not for Owner).
 */
export function plainDescription(desc: string): string {
  let t = desc.trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ');
  t = t
    .replace(/\s*\([^()]*\)/g, (m) => (PATHY.test(m) ? '' : m))
    .replace(/,?\s*(?:dans|vers|in|into)\s+`[^`]*`/gi, '')
    .replace(/`([^`]*)`/g, (_, inner: string) => (PATHY.test(inner) ? '' : inner))
    .replace(/\s*(?:selon|voir|cf\.?|see|per)\s+[\w./-]+\.md(?:\s*§\s*\d+)?/gi, '')
    .replace(/\s*[\w./-]+\.md(?:\s*§\s*\d+)?/g, '')
    .replace(/\s*§\s*\d+/g, '')
    .replace(/\s+([,.;:!?])/g, (_, p: string) => (p === ':' ? ' :' : p))
    .replace(/[,;]\s*([.!?]|$)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const first = t.match(/^.+?[.!?](?=\s+[A-ZÀ-ÖØ-Þ]|$)/u)?.[0] ?? t;
  return first.replace(/\s*:\s*$/, '').trim();
}
