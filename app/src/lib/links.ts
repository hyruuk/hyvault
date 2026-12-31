// Notes and the links between them: wikilink parsing, resolution by file
// stem (case-insensitive, like Obsidian), backlinks, the section of links.
// Pure functions over snapshot items (no DOM, no store).

import type { Item } from '../../shared/types';
import { LINKS_HEADING } from '../../shared/words';

export interface WikiLink {
  /** the text between [[ and ]] */
  inner: string;
  target: string;
  heading?: string;
  alias?: string;
  embed: boolean;
}

/** `Title`, `Title|alias`, `Title#heading`, `Title#heading|alias`. */
export function parseWikilink(inner: string, embed = false): WikiLink {
  const bar = inner.indexOf('|');
  const left = bar < 0 ? inner : inner.slice(0, bar);
  const alias = bar < 0 ? undefined : inner.slice(bar + 1).trim() || undefined;
  const hash = left.indexOf('#');
  const target = (hash < 0 ? left : left.slice(0, hash)).trim();
  const heading = hash < 0 ? undefined : left.slice(hash + 1).trim() || undefined;
  return { inner, target, heading, alias, embed };
}

const LINK_RE = /(!?)\[\[([^[\]\n]+?)\]\]/g;

/** Body without fenced code blocks and inline code (links there are not links). */
export function withoutCode(body: string): string {
  return body.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '').replace(/`[^`\n]*`/g, '');
}

/** Every wikilink of a Markdown body, in order (embeds included). */
export function wikilinks(body: string): WikiLink[] {
  const out: WikiLink[] = [];
  for (const m of withoutCode(body).matchAll(LINK_RE)) out.push(parseWikilink(m[2], m[1] === '!'));
  return out;
}

/** File name without folder and `.md`. */
export const stemOf = (path: string) => path.replace(/^.*\//, '').replace(/\.md$/i, '');

/** Key a link target is matched on: last path segment, no `.md`, case-folded. */
export function linkKey(target: string): string {
  return stemOf(target.trim()).normalize('NFC').trim().toLocaleLowerCase('en');
}

export const isNote = (i: Item) => i.type === 'note';
export const isArchived = (i: Item) => i.path.startsWith('archive/');

/** The title shown for a note: its file name (AGENTS.md: the file name is the title). */
export function noteTitleOf(i: Item): string {
  return stemOf(i.path);
}

export interface NoteIndex {
  /** notes outside archive/, sorted by path */
  notes: Item[];
  byPath: Map<string, Item>;
  /** linkKey → note (file stems first, then `title` fields) */
  byKey: Map<string, Item>;
  /** path → paths it links to (resolved, no self links) */
  out: Map<string, Set<string>>;
  /** path → paths that link to it */
  back: Map<string, Set<string>>;
  /** path → its unresolved link targets */
  missing: Map<string, string[]>;
}

export function buildNoteIndex(items: Item[]): NoteIndex {
  const all = items.filter(isNote).sort((a, b) => Number(isArchived(a)) - Number(isArchived(b)) || a.path.localeCompare(b.path));
  const byKey = new Map<string, Item>();
  for (const n of all) {
    const k = linkKey(n.path);
    if (!byKey.has(k)) byKey.set(k, n);
  }
  for (const n of all) {
    if (typeof n.fm.title !== 'string') continue;
    const k = linkKey(n.fm.title);
    if (k && !byKey.has(k)) byKey.set(k, n);
  }
  const notes = all.filter((n) => !isArchived(n));
  const byPath = new Map(all.map((n) => [n.path, n]));
  const out = new Map<string, Set<string>>();
  const back = new Map<string, Set<string>>();
  const missing = new Map<string, string[]>();
  for (const n of notes) {
    const targets = new Set<string>();
    const miss: string[] = [];
    for (const l of wikilinks(n.body)) {
      if (!l.target) continue;
      const t = byKey.get(linkKey(l.target));
      if (!t) miss.push(l.target);
      else if (t.path !== n.path) targets.add(t.path);
    }
    out.set(n.path, targets);
    if (miss.length) missing.set(n.path, miss);
    for (const t of targets) {
      if (!back.has(t)) back.set(t, new Set());
      back.get(t)!.add(n.path);
    }
  }
  return { notes, byPath, byKey, out, back, missing };
}

export function resolveNote(index: NoteIndex, target: string): Item | undefined {
  return target.trim() ? index.byKey.get(linkKey(target)) : undefined;
}

/** Notes that link to `path`, by title. */
export function backlinksOf(index: NoteIndex, path: string): Item[] {
  return [...(index.back.get(path) ?? [])]
    .map((p) => index.byPath.get(p))
    .filter((x): x is Item => !!x)
    .sort((a, b) => noteTitleOf(a).localeCompare(noteTitleOf(b), 'en'));
}

/** The line of `body` around the first link to one of `keys`, for a backlink preview. */
export function linkContext(body: string, targetKeys: string[], max = 160): string | undefined {
  const keys = new Set(targetKeys);
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line.includes('[[')) continue;
    for (const m of line.matchAll(LINK_RE)) {
      if (!keys.has(linkKey(parseWikilink(m[2]).target))) continue;
      const text = line
        .replace(/^(#+|[-*+]|\d+\.)\s+/, '')
        .replace(LINK_RE, (_, __, inner: string) => {
          const l = parseWikilink(inner);
          return l.alias ?? l.target;
        })
        .replace(/[*_`]+/g, '')
        .trim();
      return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, '') + '…' : text;
    }
  }
  return undefined;
}

export const noteHref = (path: string) => `#/notes/${encodeURIComponent(path)}`;

// ------------------------------------------------------------------ the section of links

/**
 * Append `- [[title]]` to the section of links at the end of a note
 * (created with this heading when missing). Returns null when the section already links there.
 */
export function appendLink(body: string, title: string, heading: string): string | null {
  const line = `- [[${title}]]`;
  const key = linkKey(title);
  const lines = body.replace(/\s+$/, '').split('\n');
  const at = lines.findIndex((l) => LINKS_HEADING.test(l));
  if (at < 0) {
    const head = body.replace(/\s+$/, '');
    return `${head ? head + '\n\n' : ''}## ${heading}\n\n${line}\n`;
  }
  // the section ends at the next heading of level 1 or 2
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    if (/^#{1,2}\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const section = lines.slice(at + 1, end).join('\n');
  if (wikilinks(section).some((l) => linkKey(l.target) === key)) return null;
  // after the section's last non-empty line
  let last = end - 1;
  while (last > at && !lines[last].trim()) last--;
  const insert = last === at ? ['', line] : [line];
  return [...lines.slice(0, last + 1), ...insert, ...lines.slice(last + 1)].join('\n') + '\n';
}

/**
 * Add a paragraph to a note or task body: at the end, or just before a
 * closing section of links so that they stay last.
 */
export function appendParagraph(body: string, text: string): string {
  const t = text.trim();
  const lines = body.replace(/\s+$/, '').split('\n');
  const at = lines.findIndex((l) => LINKS_HEADING.test(l));
  const closing = at >= 0 && !lines.slice(at + 1).some((l) => /^#{1,2}\s/.test(l));
  if (!body.trim()) return `${t}\n`;
  if (!closing) return `${lines.join('\n')}\n\n${t}\n`;
  const head = lines.slice(0, at).join('\n').replace(/\s+$/, '');
  return `${head ? head + '\n\n' : ''}${t}\n\n${lines.slice(at).join('\n')}\n`;
}

// ------------------------------------------------------------------ groups

export const KIND_ORDER = ['fleeting', 'permanent', 'literature', 'draft', 'personal', 'reference'] as const;
export type Kind = (typeof KIND_ORDER)[number];

export const KIND_LABEL: Record<string, string> = {
  fleeting: 'Ideas',
  permanent: 'Permanent',
  literature: 'Reading',
  draft: 'Drafts',
  personal: 'Personal',
  reference: 'Reference',
};

/** Singular label, for a note's own page. */
export const KIND_ONE: Record<string, string> = {
  fleeting: 'Idea',
  permanent: 'Permanent note',
  literature: 'Reading note',
  draft: 'Draft',
  personal: 'Personal',
  reference: 'Reference',
};

const FOLDER_KIND: Record<string, Kind> = { fleeting: 'fleeting', permanent: 'permanent', literature: 'literature', drafts: 'draft', personal: 'personal', reference: 'reference' };

/** Kind of a note: `kind`, else its folder. */
export function kindOf(n: Item): string {
  if (typeof n.fm.kind === 'string' && n.fm.kind) return n.fm.kind;
  if (n.path.startsWith('admin/')) return 'reference';
  return FOLDER_KIND[n.path.split('/')[1]] ?? 'fleeting';
}

/** Theme subfolder below the kind folder ("cuisine", "talks"), "" for none; admin/ → "admin". */
export function subfolderOf(n: Item): string {
  const parts = n.path.split('/');
  if (parts[0] === 'admin') return 'admin';
  return parts.slice(2, -1).join('/');
}

export function tagsOf(n: Item): string[] {
  return Array.isArray(n.fm.tags) ? (n.fm.tags as unknown[]).map(String).filter(Boolean) : [];
}

/** When a note last changed: `updated`, else `created`, else its id. */
export function noteDate(n: Item): string {
  const v = n.fm.updated ?? n.fm.created;
  if (typeof v === 'string') return v;
  const id = typeof n.fm.id === 'string' ? n.fm.id : '';
  return /^\d{12}/.test(id) ? `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}T${id.slice(8, 10)}:${id.slice(10, 12)}` : '';
}

export interface NoteGroup {
  kind: string;
  label: string;
  /** subfolder → notes ("" = the kind folder itself, first) */
  subgroups: Array<{ name: string; notes: Item[] }>;
  count: number;
}

/** Notes grouped by kind (AGENTS.md order) and theme subfolder; alphabetical inside. */
export function groupNotes(notes: Item[]): NoteGroup[] {
  const kinds = new Map<string, Map<string, Item[]>>();
  for (const n of notes) {
    const k = kindOf(n);
    if (!kinds.has(k)) kinds.set(k, new Map());
    const subs = kinds.get(k)!;
    const s = subfolderOf(n);
    if (!subs.has(s)) subs.set(s, []);
    subs.get(s)!.push(n);
  }
  const order = [...KIND_ORDER, ...[...kinds.keys()].filter((k) => !(KIND_ORDER as readonly string[]).includes(k)).sort()];
  return order
    .filter((k) => kinds.has(k))
    .map((k) => {
      const subs = kinds.get(k)!;
      const subgroups = [...subs.entries()]
        .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'en')))
        .map(([name, list]) => ({ name, notes: list.sort((a, b) => noteTitleOf(a).localeCompare(noteTitleOf(b), 'en', { sensitivity: 'base' })) }));
      return { kind: k, label: KIND_LABEL[k] ?? k, subgroups, count: subgroups.reduce((n, s) => n + s.notes.length, 0) };
    });
}

/** All tags with their number of notes, most used first. */
export function tagCounts(notes: Item[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const n of notes) for (const t of tagsOf(n)) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
}
