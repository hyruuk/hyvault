// The generated knowledge/*.json files (written by `vault knowledge`), read
// defensively: any file may be missing or from an older format, and then the
// views show a calm empty state instead of failing.

import { noteTitle } from '../../shared/paths';
import { pairKey, paperKey, readPapers as readRefusedPapers, refusedSet } from '../../shared/refused';
import type { Item } from '../../shared/types';
import type { Words } from '../../shared/words';
import { kindOf, linkKey, stemOf, type NoteIndex } from './links';
import { buildCorpus, rankSimilar, type Corpus, type Match, type RankInput } from './rank';

export interface Related {
  path: string;
  score: number;
}
export interface Theme {
  id: string;
  label: string;
  keywords: string[];
  notes: string[];
  size: number;
  /** false while the label is still the automatic proposal */
  named?: boolean;
  /** set by the nightly job when it knows: a research theme (vs personal notes, paperwork) */
  research?: boolean;
  /** the note tag that defines this theme; without it, the theme comes from clustering */
  tag?: string;
}
export interface GraphNode {
  id: string;
  title: string;
  kind?: string;
  theme?: string;
  tags?: string[];
}
export interface GraphEdge {
  source: string;
  target: string;
  kind: 'link' | 'similar';
  weight: number;
}
export interface Paper {
  title: string;
  authors: string[];
  year?: number;
  venue?: string;
  doi?: string;
  url?: string;
  cited_by?: number;
  abstract?: string;
  openalex_id?: string;
  /** title of Owner's note this paper is closest to */
  why?: string;
}

export interface Knowledge {
  related: Map<string, Related[]> | null;
  relatedModel?: string;
  themes: Theme[] | null;
  graph: { nodes: GraphNode[]; edges: GraphEdge[] } | null;
  papers: Map<string, Paper[]> | null;
  /** theme id → the OpenAlex query its suggestions came from */
  paperQueries: Map<string, string>;
  refused: Set<string>;
  /** papers Owner has read or does not want (paperKey) */
  refusedPapers: Set<string>;
  /** latest `generated` time of the files present */
  generated?: string;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function readRelated(raw: unknown): Map<string, Related[]> | null {
  const notes = obj(obj(raw)?.notes);
  if (!notes) return null;
  const m = new Map<string, Related[]>();
  for (const [path, list] of Object.entries(notes)) {
    if (!Array.isArray(list)) continue;
    const ok = list
      .map((r) => obj(r))
      .filter((r): r is Record<string, unknown> => !!r && !!str(r.path) && num(r.score) !== undefined)
      .map((r) => ({ path: r.path as string, score: r.score as number }));
    m.set(path, ok);
  }
  return m;
}

function readThemes(raw: unknown): Theme[] | null {
  const list = obj(raw)?.themes;
  if (!Array.isArray(list)) return null;
  return list
    .map((t) => obj(t))
    .filter((t): t is Record<string, unknown> => !!t && !!str(t.id))
    .map((t) => {
      const notes = strs(t.notes);
      return {
        id: t.id as string,
        label: str(t.label) ?? (t.id as string),
        keywords: strs(t.keywords),
        notes,
        size: num(t.size) ?? notes.length,
        named: typeof t.named === 'boolean' ? t.named : undefined,
        research: typeof t.research === 'boolean' ? t.research : undefined,
        tag: str(t.tag),
      };
    });
}

function readGraph(raw: unknown): Knowledge['graph'] {
  const g = obj(raw);
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return null;
  const nodes = g.nodes
    .map((n) => obj(n))
    .filter((n): n is Record<string, unknown> => !!n && !!str(n.id))
    .map((n) => ({ id: n.id as string, title: str(n.title) ?? stemOf(n.id as string), kind: str(n.kind), theme: str(n.theme), tags: strs(n.tags) }));
  const edges = g.edges
    .map((e) => obj(e))
    .filter((e): e is Record<string, unknown> => !!e && !!str(e.source) && !!str(e.target))
    .map((e) => ({ source: e.source as string, target: e.target as string, kind: e.kind === 'link' ? ('link' as const) : ('similar' as const), weight: num(e.weight) ?? 1 }));
  return { nodes, edges };
}

function readPapers(raw: unknown): Map<string, Paper[]> | null {
  const by = obj(obj(raw)?.by_theme);
  if (!by) return null;
  const m = new Map<string, Paper[]>();
  for (const [theme, list] of Object.entries(by)) {
    if (!Array.isArray(list)) continue;
    m.set(
      theme,
      list
        .map((p) => obj(p))
        .filter((p): p is Record<string, unknown> => !!p && !!str(p.title))
        .map((p) => ({
          title: (p.title as string).trim(),
          authors: strs(p.authors),
          year: num(p.year),
          venue: str(p.venue),
          doi: str(p.doi)?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''),
          url: str(p.url),
          cited_by: num(p.cited_by),
          abstract: str(p.abstract),
          openalex_id: str(p.openalex_id),
          why: str(p.why),
        })),
    );
  }
  return m;
}

/** Typed view of `snapshot.knowledge`. */
export function readKnowledge(k: Record<string, unknown> | undefined): Knowledge {
  const src = k ?? {};
  const generated = ['related', 'themes', 'graph', 'papers']
    .map((n) => str(obj(src[n])?.generated))
    .filter((x): x is string => !!x)
    .sort()
    .pop();
  return {
    related: readRelated(src.related),
    relatedModel: str(obj(src.related)?.model),
    themes: readThemes(src.themes),
    graph: readGraph(src.graph),
    papers: readPapers(src.papers),
    paperQueries: new Map(Object.entries(obj(obj(src.papers)?.queries) ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')),
    refused: refusedSet(src.refused),
    refusedPapers: new Set(readRefusedPapers(src.refused).map((p) => p.toLowerCase())),
    generated,
  };
}

export const hasKnowledge = (k: Knowledge) => !!(k.related || k.themes || k.graph);

/**
 * Suggestions for a note: related notes that still exist, are not refused,
 * and that the note does not already link to. `linksBack` marks notes that
 * already link here.
 */
export function suggestionsFor(k: Knowledge, index: NoteIndex, path: string): Array<Related & { item: Item; linksBack: boolean }> {
  const list = k.related?.get(path) ?? [];
  const out = index.out.get(path) ?? new Set<string>();
  const back = index.back.get(path) ?? new Set<string>();
  return list
    .filter((r) => r.path !== path && index.byPath.has(r.path) && !out.has(r.path) && !k.refused.has(pairKey(path, r.path)))
    .map((r) => ({ ...r, item: index.byPath.get(r.path)!, linksBack: back.has(r.path) }));
}

// ------------------------------------------------------------------ quick related (client side)

const corpusCache = new WeakMap<NoteIndex, Corpus>();
const rankInput = (n: Item): RankInput => ({ id: n.path, title: stemOf(n.path), text: n.body, tags: Array.isArray(n.fm.tags) ? (n.fm.tags as unknown[]).map(String) : [] });

/** One BM25 corpus of the notes per note index. */
export function notesCorpus(index: NoteIndex): Corpus {
  let c = corpusCache.get(index);
  if (!c) corpusCache.set(index, (c = buildCorpus(index.notes.map(rankInput))));
  return c;
}

export interface QuickRelated {
  path: string;
  item: Item;
  /** what they share: #tags first, then words */
  shared: string[];
  linksBack: boolean;
}

/**
 * Notes close to a note by shared tags and words (BM25), for a note the
 * nightly job has not seen yet. Same rules as the job's suggestions: no self,
 * no note it already links to, no refused pair; personal notes only for a
 * personal note.
 */
export function quickRelated(k: Knowledge, index: NoteIndex, path: string, limit = 5): QuickRelated[] {
  const note = index.byPath.get(path);
  if (!note) return [];
  const out = index.out.get(path) ?? new Set<string>();
  const back = index.back.get(path) ?? new Set<string>();
  const personal = isPersonalNote(path, index);
  return rankSimilar(notesCorpus(index), rankInput(note), {
    limit,
    exclude: (id) => out.has(id) || k.refused.has(pairKey(path, id)) || (!personal && isPersonalNote(id, index)),
  }).map((m) => ({ path: m.id, item: index.byPath.get(m.id)!, shared: explainMatch(m), linksBack: back.has(m.id) }));
}

function explainMatch(m: Match): string[] {
  const tags = m.tags.map((t) => `#${t}`);
  return [...tags, ...m.words.filter((w) => !m.tags.some((t) => t.toLowerCase() === w.toLowerCase()))].slice(0, 3);
}

/** What a note shares with another (for a suggestion of the nightly job): tags, then words; [] when only the meaning is close. */
export function sharedWith(index: NoteIndex, path: string, other: string): string[] {
  const a = index.byPath.get(path);
  if (!a) return [];
  const m = rankSimilar(notesCorpus(index), rankInput(a), { exclude: (id) => id !== other, minWords: 1, relative: 0, limit: 1 })[0];
  return m ? explainMatch(m) : [];
}

/** Themes of each note path, in themes.json order (a note with several theme tags is in several). */
export function themesOfNote(k: Knowledge): Map<string, Theme[]> {
  const m = new Map<string, Theme[]>();
  for (const t of k.themes ?? [])
    for (const p of t.notes) {
      const list = m.get(p) ?? [];
      if (!list.includes(t)) m.set(p, [...list, t]);
    }
  return m;
}

/** Paper suggestions still to show: not refused, by DOI or OpenAlex id. */
export function visiblePapers(k: Knowledge, papers: Paper[]): Paper[] {
  return papers.filter((p) => {
    const key = paperKey(p)?.toLowerCase();
    const alt = p.openalex_id?.toLowerCase();
    return !(key && k.refusedPapers.has(key)) && !(alt && k.refusedPapers.has(alt));
  });
}

// ------------------------------------------------------------------ research themes

const isPersonalNote = (path: string, index: NoteIndex) => {
  const n = index.byPath.get(path);
  return path.startsWith('admin/') || path.startsWith('notes/personal/') || (!!n && kindOf(n) === 'personal');
};

/**
 * A research theme: `research` when the nightly job sets it; otherwise the
 * rule of the papers job: at least half its notes are not personal notes
 * nor paperwork (admin/).
 */
export function isResearchTheme(t: Theme, index: NoteIndex): boolean {
  if (typeof t.research === 'boolean') return t.research;
  if (!t.notes.length) return true;
  const personal = t.notes.filter((p) => isPersonalNote(p, index)).length;
  return 2 * (t.notes.length - personal) >= t.notes.length;
}

/**
 * A theme's notes, most central first: most written links (both ways), then
 * most recently changed. Archived notes are left out.
 */
export function centralNotes(t: Theme, index: NoteIndex): Item[] {
  const degree = (p: string) => (index.out.get(p)?.size ?? 0) + (index.back.get(p)?.size ?? 0);
  const date = (n: Item) => String(n.fm.updated ?? n.fm.created ?? '');
  return t.notes
    .map((p) => index.byPath.get(p))
    .filter((n): n is Item => !!n && !n.path.startsWith('archive/'))
    .sort((a, b) => degree(b.path) - degree(a.path) || date(b).localeCompare(date(a)) || a.path.localeCompare(b.path));
}

/** Ids of the research themes. */
export function researchThemeIds(k: Knowledge, index: NoteIndex): Set<string> {
  return new Set((k.themes ?? []).filter((t) => isResearchTheme(t, index)).map((t) => t.id));
}

// ------------------------------------------------------------------ papers → literature notes

const PARTICLES = new Set(['van', 'von', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'du', 'des', 'le', 'la', 'dos', 'das', 'ten', 'ter', 'bin', 'al']);

/** Extract the family name for an author list. */
export function familyName(author: string): string {
  const a = author.trim();
  if (!a) return '';
  if (a.includes(',')) return a.split(',')[0].trim();
  const parts = a.split(/\s+/);
  let i = parts.length - 1;
  while (i > 1 && PARTICLES.has(parts[i - 1].toLowerCase())) i--;
  return parts.slice(i).join(' ');
}

/** Short title: before the subtitle, at most 8 words and about 60 characters. */
export function shortTitle(title: string): string {
  const main =
    title
      .split(/[:?.!]\s/)[0]
      .replace(/[:?.!]$/, '')
      .trim() || title.trim();
  const words = main.split(/\s+/).slice(0, 8);
  let out = '';
  for (const w of words) {
    if ((out + ' ' + w).trim().length > 60) break;
    out = (out + ' ' + w).trim();
  }
  return out || main.slice(0, 60);
}

/** `<Author> <Year> <Short title>`, safe as a file name (AGENTS.md). */
export function literatureTitle(p: Paper): string {
  const who = p.authors.length ? familyName(p.authors[0]) : '';
  return noteTitle([who, p.year ? String(p.year) : '', shortTitle(p.title)].filter(Boolean).join(' '), 90);
}

/** Short citation label. */
export function authorsShort(authors: string[]): string {
  const names = authors.map(familyName).filter(Boolean);
  if (names.length <= 2) return names.join(' and ');
  return `${names[0]}, ${names[1]} et al.`;
}

export const doiUrl = (doi: string) => `https://doi.org/${doi}`;

/** Literature note that already exists for a paper (same DOI, or same file name). */
export function existingLiterature(notes: Item[], p: Paper): Item | undefined {
  const doi = p.doi?.toLowerCase();
  const name = literatureTitle(p).toLowerCase();
  return notes.find((n) => (doi && typeof n.fm.doi === 'string' && n.fm.doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '') === doi) || stemOf(n.path).toLowerCase() === name);
}

/**
 * The 2–3 notes of a theme a new reading note should link to: the note the
 * paper was found from (`why`) first, then the theme's notes closest to the
 * paper's title and abstract (client-side ranking), then the theme's first
 * (most central) notes. Personal notes and other reading notes are left out.
 * Returns note titles.
 */
export function literatureLinks(p: Paper, theme: Theme | undefined, index: NoteIndex, max = 3): string[] {
  const out: string[] = [];
  const add = (title: string) => {
    if (out.length < max && !out.some((t) => linkKey(t) === linkKey(title))) out.push(title);
  };
  if (p.why) {
    const n = index.byKey.get(linkKey(p.why));
    if (n) add(stemOf(n.path));
  }
  if (!theme) return out;
  const members = centralNotes(theme, index).filter((n) => !isPersonalNote(n.path, index) && kindOf(n) !== 'literature');
  const corpus = buildCorpus(members.map(rankInput));
  for (const m of rankSimilar(corpus, { id: '', title: p.title, text: p.abstract ?? '' }, { limit: max, minWords: 1, relative: 0.5 })) add(stemOf(m.id));
  for (const n of members) if (out.length < 2) add(stemOf(n.path));
  return out;
}

/** The tag that defines the theme, else up to three from its keywords (as tags are written: lowercase, no spaces). */
export function themeTags(theme: Theme | undefined, max = 3): string[] {
  if (theme?.tag) return [theme.tag];
  const out: string[] = [];
  for (const w of theme?.keywords ?? []) {
    const t = w.trim().toLowerCase().replace(/\s+/g, '-').replace(/^#/, '');
    if (t.length >= 3 && /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(t) && !out.includes(t)) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Frontmatter and body of the literature note for a paper; headings in the words of the vault. */
export function literatureNote(p: Paper, now: string, id: string, words: Words, extra: { links?: string[]; tags?: string[] } = {}): { fm: Record<string, unknown>; body: string } {
  const fm = {
    type: 'note',
    kind: 'literature',
    id,
    title: p.title,
    created: now,
    source: 'app',
    tags: extra.tags?.length ? extra.tags : undefined,
    doi: p.doi,
    url: p.url ?? (p.doi ? doiUrl(p.doi) : undefined),
  };
  const ref = [p.authors.join(', '), [p.venue, p.year].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
  const links = [`## ${words.links}`, extra.links?.map((t) => `- [[${t}]]`).join('\n')].filter(Boolean).join('\n\n');
  const body = [ref, p.abstract ? `## ${words.abstract}\n\n${p.abstract.trim()}` : '', `## ${words.notes}`, links].filter(Boolean).join('\n\n');
  return { fm, body: body + '\n' };
}
