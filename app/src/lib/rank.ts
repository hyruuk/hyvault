// Client-side similarity: BM25 over titles, tags and text, for what the
// nightly job has not computed yet (a note written a minute ago) and for
// « Ressemble à » when filing a capture. Words are folded (accents, case),
// stop words dropped, plurals lightly reduced; each shared word keeps the
// spelling it had in the query, to explain a match in plain words.

import type { Item } from '../../shared/types';
import { fold } from './search';

const STOP = new Set(
  `a à afin ai aie ainsi alors au aucun aussi autre aux avant avec avoir bon car ce ceci cela celle celles celui ces cet cette chaque chez ci comme comment dans de des donc dont du elle elles en encore entre est et etc été être eu fait faire faut il ils je jusqu la le les leur leurs lui ma mais me même mes moi mon ne ni non nos notre nous on ou où par pas peu peut plus pour pourquoi qu quand que quel quelle quelles quels qui sa sans se ses si son sont sous sur ta te tes toi ton tous tout toute toutes très tu un une va vers voir vos votre vous ça
  about after again all also an and any are as at be been before being both but by can could did do does doing down each few for from had has have having he her here hers him his how if in into is it its just like more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who why will with would you your
  idee idea note tache task penser think`
    .split(/\s+/)
    .map((w) => fold(w)),
);

/** Folded word → normalised key (light singular), or null for a stop word / a too short word. */
export function wordKey(folded: string): string | null {
  if (folded.length < 3 || STOP.has(folded) || /^\d+$/.test(folded)) return null;
  let w = folded;
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 4 && /[^s]s$|x$/.test(w)) w = w.slice(0, -1);
  return STOP.has(w) ? null : w;
}

/** The words of a text: key and spelling as written (first one seen). */
export function words(text: string): Array<{ key: string; surface: string }> {
  const out: Array<{ key: string; surface: string }> = [];
  for (const m of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu)) {
    for (const part of m[0].split(/['’]/)) {
      const k = wordKey(fold(part));
      if (k) out.push({ key: k, surface: part });
    }
  }
  return out;
}

/** Plain words of Markdown (links, marks and URLs out). */
function plain(md: string): string {
  return md
    .replace(/^---[\s\S]*?^---$/m, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+))?\]\]/g, (_, t: string, a?: string) => a ?? t.replace(/#.*$/, ''))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`~|]+/g, ' ');
}

export interface RankInput {
  id: string;
  title: string;
  text: string;
  tags?: string[];
}

interface Doc {
  id: string;
  tf: Map<string, number>;
  len: number;
  tags: Set<string>;
}

export interface Corpus {
  docs: Doc[];
  df: Map<string, number>;
  avgLen: number;
}

/** Title words count three times: a title says what a note is about. */
const TITLE_WEIGHT = 3;
/** Long bodies are cut: the beginning of a note carries its idea. */
const MAX_WORDS = 600;

export function buildCorpus(inputs: RankInput[]): Corpus {
  const df = new Map<string, number>();
  const docs: Doc[] = inputs.map((d) => {
    const tf = new Map<string, number>();
    const add = (k: string, n: number) => tf.set(k, (tf.get(k) ?? 0) + n);
    for (const w of words(d.title)) add(w.key, TITLE_WEIGHT);
    for (const w of words(plain(d.text)).slice(0, MAX_WORDS)) add(w.key, 1);
    const tags = new Set((d.tags ?? []).map((t) => fold(t)));
    for (const t of tags) for (const w of words(t)) add(w.key, 1);
    for (const k of tf.keys()) df.set(k, (df.get(k) ?? 0) + 1);
    let len = 0;
    for (const n of tf.values()) len += n;
    return { id: d.id, tf, len, tags };
  });
  const avgLen = docs.length ? docs.reduce((n, d) => n + d.len, 0) / docs.length : 1;
  return { docs, df, avgLen: avgLen || 1 };
}

export interface Match {
  id: string;
  score: number;
  /** tags both have (as written in the query's tags) */
  tags: string[];
  /** the shared words that weigh most, as written in the query */
  words: string[];
}

export interface RankOptions {
  limit?: number;
  exclude?: (id: string) => boolean;
  /** at least this many shared words when no tag is shared (default 2) */
  minWords?: number;
  /** drop matches below this fraction of the best score (default 0.3) */
  relative?: number;
}

const K1 = 1.2;
const B = 0.75;
/** A shared tag is worth a strong shared word. */
const TAG_BONUS = 2.5;

/**
 * Documents of `corpus` closest to `query`, best first. Each match says what
 * it shares (tags, then up to three words), so the UI can explain it.
 */
export function rankSimilar(corpus: Corpus, query: RankInput, opts: RankOptions = {}): Match[] {
  const { limit = 5, exclude, minWords = 2, relative = 0.3 } = opts;
  const qWords = [...words(query.title), ...words(query.title), ...words(plain(query.text)).slice(0, MAX_WORDS)];
  const qtf = new Map<string, number>();
  const surface = new Map<string, string>();
  for (const w of qWords) {
    qtf.set(w.key, (qtf.get(w.key) ?? 0) + 1);
    if (!surface.has(w.key)) surface.set(w.key, w.surface);
  }
  const qTags = new Map((query.tags ?? []).map((t) => [fold(t), t]));
  const N = corpus.docs.length;
  const out: Match[] = [];
  for (const d of corpus.docs) {
    if (d.id === query.id || exclude?.(d.id)) continue;
    let score = 0;
    const shared: Array<[string, number]> = [];
    for (const [k, qn] of qtf) {
      const n = d.tf.get(k);
      if (!n) continue;
      const df = corpus.df.get(k) ?? 1;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const part = idf * ((n * (K1 + 1)) / (n + K1 * (1 - B + (B * d.len) / corpus.avgLen))) * Math.min(2, 1 + Math.log(qn));
      score += part;
      shared.push([k, part]);
    }
    const tags = [...qTags.keys()].filter((t) => d.tags.has(t)).map((t) => qTags.get(t)!);
    score += TAG_BONUS * tags.length;
    if (!tags.length && shared.length < minWords) continue;
    if (score <= 0) continue;
    shared.sort((a, b) => b[1] - a[1]);
    out.push({ id: d.id, score, tags, words: shared.slice(0, 3).map(([k]) => surface.get(k) ?? k) });
  }
  out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const best = out[0]?.score ?? 0;
  return out.filter((m) => m.score >= best * relative).slice(0, limit);
}

/**
 * Up to `limit` items that look like a text (« Ressemble à » when filing a
 * capture): shared tags or at least two shared words, and within half of the
 * best score.
 */
export function similarItems(text: string, items: Item[], titleOf: (i: Item) => string, limit = 3): Array<{ item: Item; match: Match }> {
  const byId = new Map(items.map((i) => [i.path, i]));
  const corpus = buildCorpus(items.map((i) => ({ id: i.path, title: titleOf(i), text: i.body, tags: Array.isArray(i.fm.tags) ? (i.fm.tags as unknown[]).map(String) : [] })));
  return rankSimilar(corpus, { id: '', title: '', text }, { limit, relative: 0.5 }).map((m) => ({ item: byId.get(m.id)!, match: m }));
}
