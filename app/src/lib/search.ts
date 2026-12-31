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
}

/** Plain text of a Markdown body, for searching and snippets. */
export function plainText(md: string): string {
  return md
    .replace(/\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+))?\]\]/g, (_, t: string, a?: string) => a ?? t.replace(/#.*$/, ''))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}(#+|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_`~]+/g, '')
    .replace(/[ \t]+/g, ' ');
}

export function buildSearch(items: Item[], titled: (item: Item) => string = noteTitleOf): SearchDoc[] {
  return items.map((item) => {
    const title = titled(item);
    const raw = plainText((typeof item.fm.summary === 'string' ? item.fm.summary + '\n\n' : '') + item.body);
    return { item, title, t: fold(title), tags: fold(tagsOf(item).join(' ')), body: fold(raw), raw };
  });
}

export interface Hit {
  item: Item;
  title: string;
  score: number;
  /** text around the first body match, with the matches as [start, end) ranges */
  snippet?: { text: string; marks: Array<[number, number]> };
}

/**
 * Every term must match the title, a tag or the body (as a substring of the
 * folded text). Title matches rank first, then tags, then body frequency.
 */
export function search(docs: SearchDoc[], query: string, limit = 60): Hit[] {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const hits: Hit[] = [];
  for (const d of docs) {
    let score = 0;
    let ok = true;
    let firstBody = -1;
    let firstLen = 0;
    for (const term of terms) {
      let best = 0;
      for (const v of variants(term)) {
        let s = 0;
        const inTitle = d.t.indexOf(v);
        if (inTitle >= 0) s += inTitle === 0 || /[^\p{L}\p{N}]/u.test(d.t[inTitle - 1]) ? 12 : 8;
        if (d.tags.includes(v)) s += 6;
        const at = d.body.indexOf(v);
        if (at >= 0) {
          let n = 0;
          for (let i = at; i >= 0 && n < 5; i = d.body.indexOf(v, i + v.length)) n++;
          s += 1 + n;
          if (firstBody < 0 || at < firstBody) {
            firstBody = at;
            firstLen = v.length;
          }
        }
        best = Math.max(best, s);
      }
      if (!best) {
        ok = false;
        break;
      }
      score += best;
    }
    if (!ok) continue;
    hits.push({ item: d.item, title: d.title, score, snippet: firstBody >= 0 ? snippet(d, terms, firstBody, firstLen) : undefined });
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'en')).slice(0, limit);
}

/**
 * About 160 characters of the raw text around a match. Folding keeps one
 * character per character for Latin text (combining marks are dropped one
 * by one, œ → oe adds one), so positions are mapped back through a table.
 */
function snippet(d: SearchDoc, terms: string[], at: number, len: number): Hit['snippet'] {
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
  // marks: every term occurrence inside the snippet text
  const ft = fold(text);
  const marks: Array<[number, number]> = [];
  const tmap: number[] = [];
  for (let i = 0; i < text.length; i++) for (let k = 0; k < fold(text[i]).length; k++) tmap.push(i);
  for (const term of terms) {
    for (const v of variants(term)) {
      for (let i = ft.indexOf(v); i >= 0; i = ft.indexOf(v, i + v.length)) {
        marks.push([tmap[i], (tmap[i + v.length - 1] ?? tmap[i]) + 1]);
      }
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
