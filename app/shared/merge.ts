// Two people changed the same file: put both changes together, without asking.
// `base` is the text both started from. What only one side touched is taken as
// it is. Where both wrote different things in the same place, both are kept,
// one after the other: nothing that someone wrote is ever dropped.

import { applyPatch, parseFile, patchFile, splitFile, type Frontmatter, type FrontmatterPatch } from './frontmatter';

export interface Merged {
  text: string;
  /** Somewhere in the text, two versions of the same passage follow each other. */
  both: boolean;
  /** Values of the header that both changed: theirs, where mine was kept. */
  lost?: string[];
}

/** Above this, comparing line by line would be too slow on a phone. */
const MOST = 16_000_000;

/** For each part of `a`, its place in `b` in the longest common sequence, or -1. */
function match(a: string[], b: string[]): Int32Array {
  const at = new Int32Array(a.length).fill(-1);
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) { at[start] = start; start++; }
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) at[--endA] = --endB;
  const n = endA - start, m = endB - start;
  if (!n || !m || n * m > MOST) return at;
  const w = m + 1, best = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      best[i * w + j] = a[start + i] === b[start + j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[start + i] === b[start + j]) at[start + i++] = start + j++;
    else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++;
    else j++;
  }
  return at;
}

interface Part { base: string[]; mine: string[]; theirs: string[]; same: boolean }

/** Cut the three texts at what all of them share. */
function parts(base: string[], mine: string[], theirs: string[]): Part[] {
  const m = match(base, mine), t = match(base, theirs);
  const out: Part[] = [];
  let i = 0, j = 0, k = 0;
  const until = (b: number, x: number, y: number) => {
    if (b > i || x > j || y > k) out.push({ base: base.slice(i, b), mine: mine.slice(j, x), theirs: theirs.slice(k, y), same: false });
  };
  for (let b = 0; b < base.length; b++) {
    if (m[b] < 0 || t[b] < 0) continue;
    until(b, m[b], t[b]);
    const last = out[out.length - 1];
    if (last?.same) for (const side of [last.base, last.mine, last.theirs]) side.push(base[b]);
    else out.push({ base: [base[b]], mine: [base[b]], theirs: [base[b]], same: true });
    i = b + 1; j = m[b] + 1; k = t[b] + 1;
  }
  until(base.length, mine.length, theirs.length);
  return out;
}

const equal = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The side that changed, when only one did or both did the same. */
function one({ base, mine, theirs }: Part): string[] | undefined {
  if (equal(mine, theirs) || equal(base, theirs)) return mine;
  return equal(base, mine) ? theirs : undefined;
}

const BOX = /^\[[ xX]\]$/;
const TOKENS = /\[[ xX]\]|\n|[^\S\n]+|(?:(?!\[[ xX]\])\S)+/g;

/**
 * Two changes inside the same lines, such as a step ticked here and reworded
 * there. Only when a few words that nobody touched stand between them:
 * otherwise the sentence could end up saying what neither wrote.
 */
function words(part: Part): string | undefined {
  const cut = (lines: string[]) => lines.join('').match(TOKENS) ?? [];
  let out = '', last: 'mine' | 'theirs' | undefined, apart = Infinity;
  for (const p of parts(cut(part.base), cut(part.mine), cut(part.theirs))) {
    if (p.same) {
      out += p.base.join('');
      apart = p.base.includes('\n') ? Infinity : apart + p.base.filter((x) => x.trim()).length;
      continue;
    }
    const kept = one(p);
    if (!kept) return undefined;
    out += kept.join('');
    if (p.base.length === 1 && BOX.test(p.base[0]) && kept.length === 1 && BOX.test(kept[0])) continue;
    const side = equal(p.base, p.mine) ? 'theirs' : equal(p.base, p.theirs) ? 'mine' : undefined;
    if (side && last && side !== last && apart < 3) return undefined;
    last = side ?? last;
    apart = 0;
  }
  return out;
}

const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const ended = (text: string) => (!text || text.endsWith('\n') ? text : text + '\n');

export function mergeText(base: string, mine: string, theirs: string): Merged {
  if (mine === theirs || theirs === base) return { text: mine, both: false };
  if (mine === base) return { text: theirs, both: false };
  let text = '', both = false;
  for (const p of parts(lines(ended(base)), lines(ended(mine)), lines(ended(theirs)))) {
    const kept = one(p)?.join('') ?? (p.base.length ? words(p) : undefined);
    if (kept !== undefined) { text += kept; continue; }
    // Two additions at the same place are only that. Two versions of a passage are worth a word to its owner.
    if (p.base.some((l) => l.trim())) both = true;
    // What both added is written once.
    let same = 0;
    while (same < p.mine.length && same < p.theirs.length && p.mine[same] === p.theirs[same]) same++;
    const rest = p.mine.slice(same).join('');
    // Already there when a change is sent a second time.
    const other = p.theirs.join(''), own = `\n${other}`.includes(`\n${rest}`) ? '' : rest;
    // Two paragraphs stay two, two items of a list stay together.
    const gap = other.trim() && own.trim() && !/\n\s*\n$/.test(other) && !/^\s*\n/.test(own) && !/^\s*(?:[-*+>|]|\d+[.)])/.test(own) ? '\n' : '';
    text += other + gap + own;
  }
  return { text, both };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isList = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null);

/** Written by the way: not worth a word when both did. */
const MARKS = new Set(['updated', 'picked', 'proposed', 'done']);
const shown = (key: string, value: unknown) => {
  const text = value === undefined || value === null ? 'removed' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `${key}: ${text.length > 80 ? text.slice(0, 77) + '…' : text}`;
};

/** What to change in their header so that it also holds my changes. Where both changed a value, mine is kept and theirs is told. */
function mergeHeader(base: Frontmatter, mine: Frontmatter, theirs: Frontmatter): { patch: FrontmatterPatch; lost?: string[] } {
  const patch: FrontmatterPatch = {}, lost: string[] = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    const b = base[key], m = mine[key], t = theirs[key];
    if (same(m, b) || same(m, t)) continue;
    if (key === 'updated' && typeof m === 'string' && typeof t === 'string' && t > m) continue;
    const was = isList(b) ? b : [];
    const lists = isList(m) && isList(t);
    if (!lists && !same(t, b) && !MARKS.has(key)) lost.push(shown(key, t));
    patch[key] = lists
      ? [...t.filter((x) => m.includes(x) || !was.includes(x)), ...m.filter((x) => !t.includes(x) && !was.includes(x))]
      : m ?? null;
  }
  return { patch, ...(lost.length ? { lost } : {}) };
}

/** A Markdown file with its header: value by value above, passage by passage below. */
export function mergeFile(base: string, mine: string, theirs: string): Merged {
  if (mine === theirs || theirs === base) return { text: mine, both: false };
  if (mine === base) return { text: theirs, both: false };
  const [b, m, t] = [base, mine, theirs].map(parseFile);
  if (b.error || m.error || t.error || splitFile(mine).raw === null || splitFile(theirs).raw === null) return mergeText(base, mine, theirs);
  const body = mergeText(b.body, m.body, t.body);
  const { patch, lost } = mergeHeader(b.fm, m.fm, t.fm);
  return { text: patchFile(theirs, patch, body.text), both: body.both, ...(lost ? { lost } : {}) };
}

type Content = { fm: Frontmatter; body: string };
const sameBody = (a: string, b: string) => a.trim() === b.trim();

/** The same words and values, apart from what is written by the way. */
export const sameContent = (a: Content, b: Content) => sameBody(a.body, b.body)
  && [...new Set([...Object.keys(a.fm), ...Object.keys(b.fm)])].every((key) => MARKS.has(key) || same(a.fm[key], b.fm[key]));

/** A change made from one state of a file, to make on another one. */
export function rebase(from: Content, change: { fm?: FrontmatterPatch; body?: string }, now: Content): { fm?: FrontmatterPatch; body?: string } & Omit<Merged, 'text'> {
  const out: ReturnType<typeof rebase> = { both: false };
  if (change.body !== undefined) {
    const { text, both } = sameBody(from.body, now.body) ? { text: change.body, both: false } : mergeText(from.body, change.body, now.body);
    out.body = text;
    out.both = both;
  }
  if (change.fm) {
    const { patch, lost } = mergeHeader(from.fm, applyPatch(from.fm, change.fm), now.fm);
    out.fm = Object.fromEntries(Object.entries(change.fm).flatMap(([key, value]) =>
      (same(from.fm[key], now.fm[key]) ? [[key, value]] : key in patch ? [[key, patch[key]]] : [])));
    if (lost) out.lost = lost;
  }
  return out;
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Whether two texts found under one name are about different things, not two states of one file. */
export function another(from: Content, to: Content): boolean {
  if (from.fm.id !== undefined && to.fm.id !== undefined) return !same(from.fm.id, to.fm.id);
  if (from.fm.created === undefined || to.fm.created === undefined || same(from.fm.created, to.fm.created)) return false;
  const words = new Set(from.body.split('\n').map((l) => l.trim()).filter(Boolean));
  return words.size > 0 && !to.body.split('\n').some((l) => words.has(l.trim()));
}

/** Whether a file is another one, moved to a new folder. Two files may have the same name: `others` had it before. */
export function movedTo(from: { path: string; fm: Frontmatter }, to: { path: string; fm: Frontmatter }, others: string[] = []): boolean {
  if (to.path === from.path || others.includes(to.path)) return false;
  if (from.fm.id !== undefined && to.fm.id !== undefined) return same(from.fm.id, to.fm.id);
  return nameOf(to.path) === nameOf(from.path) && same(from.fm.type, to.fm.type)
    && ['id', 'created'].every((key) => from.fm[key] === undefined || same(from.fm[key], to.fm[key]));
}
