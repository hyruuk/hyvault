// Instant full-text search over the files of the snapshot (client side).
// Accent- and case-insensitive, French and English: "eleve" finds "élève",
// "coeur" finds "cœur", "notes" finds "note".

import type { Item } from '../../shared/types';
import { noteTitleOf, tagsOf } from './links';

/** Lowercase, no diacritics, ligatures spelled out, curly quotes straightened. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/[’‘ʼ]/g, "'")
    .replace(/[“”«»]/g, '"');
}

/** Query → folded terms (words of 1+ letters or digits; `-` and `'` split). */
export function queryTerms(q: string): string[] {
  return fold(q)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A term and its light singular forms ("notes" → "note", "travaux" → "travail" is not attempted). */
export function variants(term: string): string[] {
  const out = [term];
  if (term.length > 3 && /[sx]$/.test(term)) out.push(term.slice(0, -1));
  if (term.length > 4 && term.endsWith('es')) out.push(term.slice(0, -2));
  if (term.length > 4 && term.endsWith('ies')) out.push(term.slice(0, -3) + 'y');
  return out;
}

export interface SearchDoc {
  item: Item;
  title: string;
  /** folded title, tags and body */
  t: string;
  tags: string;
  body: string;
  /** raw body, for snippets */
  raw: string;
  /** folded words of the title, tags and body */
  words: Set<string>;
}

/** Plain text of a Markdown body, for searching and snippets. */
export function plainText(md: string): string {
  return md
    .replace(/\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+))?\]\]/g, (_, t: string, a?: string) => a ?? t.replace(/#.*$/, ''))
    .replace(/!\[[^[\]]{0,1000}\]\([^)\n]{0,2000}\)/g, '')
    .replace(/\[([^[\]]{1,1000})\]\([^)\n]{1,2000}\)/g, '$1')
    .replace(/^\s{0,3}(#+|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/[ \t]+/g, ' ');
}

export function buildSearch(items: Item[], titled: (item: Item) => string = noteTitleOf): SearchIndex {
  const docs = items.map((item): SearchDoc => {
    const title = titled(item);
    const raw = plainText((typeof item.fm.summary === 'string' ? item.fm.summary + '\n\n' : '') + item.body);
    const [t, tags, body] = [title, tagsOf(item).join(' '), raw].map(fold);
    return { item, title, t, tags, body, raw, words: new Set(queryTerms(`${t} ${tags} ${body}`).filter((w) => w.length > 2)) };
  });
  const words = new Set(docs.flatMap((d) => [...d.words]));
  return { docs, words: [...words].map((word) => ({ word, letters: lettersOf(word) })) };
}

export interface Hit {
  item: Item;
  title: string;
  score: number;
  /** found through a close word, or without one of the terms */
  close?: true;
  /** text around the first body match, with the matches as [start, end) ranges */
  snippet?: { text: string; marks: Array<[number, number]> };
}

/** The documents, and every word they use with the letters it has, to find close ones. */
export interface SearchIndex {
  docs: SearchDoc[];
  words: Array<{ word: string; letters: number }>;
}

/** One bit per letter or digit. */
function lettersOf(word: string): number {
  let bits = 0;
  for (let i = 0; i < word.length; i++) bits |= 1 << word.charCodeAt(i) % 31;
  return bits;
}

/**
 * Edits (a letter added, missing, changed, or two swapped) between a term and
 * the closest beginning of a word, so that an unfinished word counts too.
 */
export function distance(term: string, word: string): number {
  let before: number[] = [];
  let last = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= term.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      const same = term[i - 1] === word[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (!same && i > 1 && j > 1 && term[i - 1] === word[j - 2] && term[i - 2] === word[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return Math.min(...last);
}

/** Words of the vault close to a term: one or two typing mistakes, or the same family ("gardening", "gardener"). */
function closeWords(index: SearchIndex, term: string): Map<string, number> {
  const out = new Map<string, number>();
  if (term.length < 4 || /^\d+$/.test(term)) return out;
  const most = term.length < 8 ? 1 : 2;
  const family = Math.max(5, Math.ceil((term.length * 2) / 3));
  const start = term.slice(0, family);
  const letters = lettersOf(term);
  for (const { word, letters: has } of index.words) {
    if (term.length >= family && word.startsWith(start)) {
      out.set(word, 1);
      continue;
    }
    if (word.length < term.length - most) continue;
    // letters that the word lacks: each one is an edit
    let missing = 0;
    for (let bits = letters & ~has; bits; bits &= bits - 1) missing++;
    if (missing > most) continue;
    const edits = distance(term, word);
    if (edits <= most) out.set(word, edits);
  }
  return out;
}

/** How well a word is found as it is written: title first, then tags, then body frequency. */
function exact(d: SearchDoc, word: string): number {
  let s = 0;
  const inTitle = d.t.indexOf(word);
  if (inTitle >= 0) s += inTitle === 0 || /[^\p{L}\p{N}]/u.test(d.t[inTitle - 1]) ? 12 : 8;
  if (d.tags.includes(word)) s += 6;
  let n = 0;
  for (let i = d.body.indexOf(word); i >= 0 && n < 5; i = d.body.indexOf(word, i + word.length)) n++;
  return n ? s + 1 + n : s;
}

/**
 * The documents that have every term, as part of a word, then those that have
 * a close word instead (`close`). When there is none at all, those that have
 * the most terms. `weigh` multiplies the score of a file, 0 leaves it out.
 */
export function search(index: SearchIndex, query: string, weigh: (item: Item) => number): Hit[] {
  const terms = queryTerms(query).map((term) => ({ as: variants(term), close: closeWords(index, term) }));
  if (!terms.length) return [];
  const found: Array<Hit & { missing: number }> = [];
  for (const d of index.docs) {
    const weight = weigh(d.item);
    if (!weight) continue;
    let score = 0;
    let missing = 0;
    let close = false;
    const seen: string[] = [];
    for (const term of terms) {
      let best = Math.max(...term.as.map((word) => exact(d, word)));
      if (best) seen.push(...term.as);
      else {
        for (const [word, edits] of term.close) {
          if (!d.words.has(word)) continue;
          seen.push(word);
          best = Math.max(best, exact(d, word) / (2 + 2 * edits));
        }
        close = true;
        if (!best) missing++;
      }
      score += best;
    }
    if (missing === terms.length) continue;
    // the text around is only looked for in the results that are shown
    found.push({ item: d.item, title: d.title, score: score * weight, missing, ...(close ? { close } : {}), get snippet() { return snippet(d, seen); } });
  }
  const least = Math.min(...found.map((h) => h.missing));
  return found.filter((h) => h.missing === least);
}

/**
 * About 160 characters of the raw text around a match. Folding keeps one
 * character per character for Latin text (combining marks are dropped one
 * by one, œ → oe adds one), so positions are mapped back through a table.
 */
function snippet(d: SearchDoc, words: string[]): Hit['snippet'] {
  let at = -1;
  let len = 0;
  for (const word of words) {
    const i = d.body.indexOf(word);
    if (i >= 0 && (at < 0 || i < at)) [at, len] = [i, word.length];
  }
  if (at < 0) return undefined;
  const map: number[] = []; // folded index → raw index
  for (let i = 0; i < d.raw.length; i++) {
    const f = fold(d.raw[i]);
    for (let k = 0; k < f.length; k++) map.push(i);
  }
  const rawAt = map[at] ?? 0;
  const rawEnd = (map[at + len - 1] ?? rawAt) + 1;
  let start = Math.max(0, rawAt - 60);
  let end = Math.min(d.raw.length, rawEnd + 100);
  if (start > 0) start = d.raw.indexOf(' ', start) + 1 || start;
  if (end < d.raw.length) end = d.raw.lastIndexOf(' ', end) > rawEnd ? d.raw.lastIndexOf(' ', end) : end;
  const piece = d.raw.slice(start, end).replace(/\s+/g, ' ');
  const text = (start > 0 ? '…' : '') + piece.trim() + (end < d.raw.length ? '…' : '');
  // marks: every occurrence inside the snippet text
  const ft = fold(text);
  const marks: Array<[number, number]> = [];
  const tmap: number[] = [];
  for (let i = 0; i < text.length; i++) for (let k = 0; k < fold(text[i]).length; k++) tmap.push(i);
  for (const v of words) {
    for (let i = ft.indexOf(v); i >= 0; i = ft.indexOf(v, i + v.length)) {
      marks.push([tmap[i], (tmap[i + v.length - 1] ?? tmap[i]) + 1]);
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const m of marks) {
    const last = merged[merged.length - 1];
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
    else merged.push([...m]);
  }
  return { text, marks: merged };
}
