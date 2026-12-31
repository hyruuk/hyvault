// App state: the snapshot plus optimistic writes.
//
// Every write goes through one queue, so writes to the same file never race.
// Each one remembers the content it was made from: when the file changed
// before its turn, both changes are put together (shared/merge.ts) on the
// version the client holds then. The UI changes at once; on a conflict (409)
// the snapshot is reloaded, and the change is tried once more on top of it.

import { useEffect, useReducer } from 'preact/hooks';
import { UNDO_BATCH } from '../shared/changes';
import { nowIn } from '../shared/dates';
import { applyPatch, parseFile, serializeFile, type Frontmatter, type FrontmatterPatch } from '../shared/frontmatter';
import { another, movedTo, rebase, sameContent } from '../shared/merge';
import { guessType, uniquePath } from '../shared/paths';
import { addPair, addPaper } from '../shared/refused';
import type { Change, Item, Merge, Snapshot, WriteResponse } from '../shared/types';
import { api, ApiError, loaded } from './api';
import { fileHref, fileTitle } from './lib/data';
import { shortTitle } from './lib/text';

export interface Toast {
  id: number;
  text: string;
  /** a link after the text, e.g. « ouvrir » the item just filed */
  link?: { href: string; label: string };
}

export interface State {
  snap: Snapshot | null;
  loading: boolean;
  error: string | null;
  /** the last refresh did not reach the vault */
  offline?: boolean;
  needsLogin?: boolean;
  pending: number;
  toasts: Toast[];
  lastSync: number | null;
}

let state: State = { snap: null, loading: false, error: null, pending: 0, toasts: [], lastSync: null };
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const getState = () => state;

export function useStore(): State {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const l = () => force(undefined);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return state;
}

// ------------------------------------------------------------------ toasts

let toastId = 0;
export function toast(text: string, ms = 4500, link?: Toast['link']) {
  const t: Toast = { id: ++toastId, text, link };
  set({ toasts: [...state.toasts, t] });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== t.id) }), ms);
}

// ------------------------------------------------------------------ clock

export function clock() {
  const tz = typeof state.snap?.config?.timezone === 'string' ? (state.snap.config.timezone as string) : 'UTC';
  const n = nowIn(tz);
  return { ...n, now: `${n.date}T${n.time}` };
}

export function configValue<T>(path: string, fallback: T): T {
  let v: unknown = state.snap?.config;
  for (const k of path.split('.')) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined;
  return (v as T) ?? fallback;
}

// ------------------------------------------------------------------ queue

let chain: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  set({ pending: state.pending + 1 });
  const run = chain.then(job);
  chain = run.catch(() => undefined).finally(() => set({ pending: state.pending - 1 }));
  return run;
}

function setItems(fn: (items: Item[]) => Item[]) {
  if (!state.snap) return;
  set({ snap: { ...state.snap, items: fn(state.snap.items) } });
}

const find = (path: string) => state.snap?.items.find((i) => i.path === path);

/** Items shown with a change that is not saved yet, as they were before it. */
const before = new Map<string, Item | undefined>();
function change(paths: string[], fn: (items: Item[]) => Item[]) {
  for (const path of paths) if (!before.has(path)) before.set(path, find(path));
  setItems(fn);
}
function putBack(paths: string[]) {
  for (const path of paths) {
    if (!before.has(path)) continue;
    const was = before.get(path);
    before.delete(path);
    setItems((items) => (!was ? items.filter((i) => i.path !== path)
      : items.some((i) => i.path === path) ? items.map((i) => (i.path === path ? was : i)) : [...items, was]));
  }
}

/** What the vault holds, without the changes that are not saved yet. */
const real = (path: string) => (before.has(path) ? before.get(path) : find(path));

/** Nothing was lost, but the owner may want to choose. */
function tell({ path, both, lost }: Merge) {
  const item = find(path);
  if (!item || !both && !lost?.length) return;
  const what = [both ? 'Both versions are in it.' : '', lost?.length ? `Yours was kept instead of “${lost.join('”, “')}”.` : ''].filter(Boolean).join(' ');
  toast(`“${shortTitle(fileTitle(item))}” also changed elsewhere. ${what}`, 9000, { href: fileHref(item), label: 'Read' });
}

function applyResult(res: WriteResponse, merged: Merge[] = []) {
  // what waited before goes first: once a change has left, nothing does
  if (state.snap && !state.snap.stuck) set({ snap: { ...state.snap, waiting: res.waiting ? (state.snap.waiting ?? 0) + 1 : 0 } });
  setItems((items) => {
    let out = items;
    for (const f of res.files) {
      before.delete(f.path);
      if (f.sha === null) {
        out = out.filter((i) => i.path !== f.path);
        continue;
      }
      const fm = f.fm ?? find(f.path)?.fm ?? {};
      const next: Item = { path: f.path, type: typeof fm.type === 'string' ? fm.type : guessType(f.path), fm, body: f.body ?? find(f.path)?.body ?? '', sha: f.sha };
      out = out.some((i) => i.path === f.path) ? out.map((i) => (i.path === f.path ? next : i)) : [...out, next];
    }
    return out;
  });
  for (const m of [...merged, ...res.merged ?? []]) tell(m);
}

async function load(fresh: boolean, afterWrite = false) {
  set({ loading: true });
  try {
    const snap = await api.snapshot(fresh);
    // a commit read before our writes is older than what we hold: keep ours
    if (afterWrite && staleShas.has(snap.sha)) {
      set({ loading: false });
      return false;
    }
    staleShas.clear();
    before.clear();
    loaded.ref = snap.ref;
    set({ snap, loading: false, error: null, offline: false, needsLogin: false, lastSync: Date.now() });
    for (const m of snap.merged ?? []) tell(m);
    return true;
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : String(e);
    set({ loading: false, error: msg, offline: e instanceof ApiError && e.code === 'offline', needsLogin: e instanceof ApiError && e.code === 'access' });
    return false;
  }
}

// After writes, reload the snapshot with ?fresh=1 once things are quiet, so
// what other writers (Assistant, the knowledge job) committed shows up and the
// cache of the API is renewed. Off in tests.
let afterWriteMs: number | null = 2500;
let afterWriteTimer: ReturnType<typeof setTimeout> | undefined;
/** Commits of snapshots read before a write of ours (a reload returning one of them is stale). */
const staleShas = new Set<string>();
export function setAfterWriteRefresh(ms: number | null) {
  afterWriteMs = ms;
}
function wrote(retry = 0) {
  if (state.snap?.sha) staleShas.add(state.snap.sha);
  if (afterWriteMs === null) return;
  clearTimeout(afterWriteTimer);
  afterWriteTimer = setTimeout(
    () => {
      if (state.pending > 0) return wrote(retry);
      void enqueue(() => load(true, true)).then((ok) => {
        if (!ok && retry < 2 && staleShas.size) wrote(retry + 1);
      });
    },
    afterWriteMs * (retry + 1),
  );
}

/** Reload the snapshot, after pending writes. */
export function refresh(fresh = true): Promise<void> {
  return enqueue(() => load(fresh)).then(() => (!fresh && state.snap?.saved ? refresh(true) : undefined));
}

async function onWriteError(e: unknown, paths: string[] = []) {
  if (e instanceof ApiError && e.code === 'other_ref') {
    toast(`${e.message}.`);
  } else if (e instanceof ApiError && e.status === 409) {
    toast('Changed elsewhere. Reloaded.');
  } else if (e instanceof ApiError && e.code === 'offline') {
    toast('Offline. Nothing was saved.');
  } else {
    toast(`Could not save. ${e instanceof Error ? e.message : String(e)}`, 8000);
  }
  // Without a connection nothing is read again: show what was there.
  if (!await load(true)) putBack(paths);
}

// ------------------------------------------------------------------ writes

type Content = Pick<Item, 'fm' | 'body'>;

/** A change to a file as `from` had it: values of its header, its text, or `content: null` to delete it. */
export type FromChange = { path: string; fm?: FrontmatterPatch; body?: string; content?: null; from: Content };

const elsewhere = (path: string) => new ApiError(409, 'conflict', `${path} changed elsewhere`);

/** The change to send, on top of what the vault holds when its turn comes. `others`: files that had the same name when it was made. */
function resolve({ from, content, ...ch }: FromChange, others: string[], merged: Merge[]): Change {
  const now = real(ch.path);
  if (content === null) {
    // Never delete words that nobody here has seen.
    if (!now?.sha || !sameContent(from, now)) throw elsewhere(ch.path);
    return { path: ch.path, content, sha: now.sha };
  }
  const there = now?.sha && !another(from, now) ? now : state.snap?.items.find((i) => i.sha && movedTo({ path: ch.path, fm: from.fm }, i, others));
  if (!there) {
    if (ch.body === undefined) throw elsewhere(ch.path);
    // Deleted meanwhile, or its name went to another file: the words come back.
    return { path: now ? uniquePath(ch.path, pathTaken) : ch.path, content: serializeFile(applyPatch(from.fm, ch.fm ?? {}), ch.body) };
  }
  const { both, lost, ...change } = rebase(from, ch, there);
  if (both || lost) merged.push({ path: there.path, both, lost });
  return { path: there.path, sha: there.sha, ...change };
}

const namesakes = (path: string) => (state.snap?.items ?? []).map((i) => i.path).filter((p) => p !== path && p.endsWith(path.slice(path.lastIndexOf('/'))));

/** Send a change when its turn comes, and once more on top of what is there when the vault moved. */
function send(paths: string[], job: (merged: Merge[]) => Promise<WriteResponse>): Promise<boolean> {
  return enqueue(async () => {
    for (let again = false; ; again = true) {
      const merged: Merge[] = [];
      try {
        const res = await job(merged);
        applyResult(res, merged);
        // Saved under another path: what is at this one was not changed.
        putBack(paths.filter((path) => !res.files.some((f) => f.path === path)));
        wrote();
        return true;
      } catch (e) {
        if (!again && e instanceof ApiError && e.code === 'conflict' && await load(true)) continue;
        await onWriteError(e, paths);
        return false;
      }
    }
  });
}

/**
 * Patch one item's frontmatter (and body). Resolves true when saved. `from`:
 * what the change was made from, when it is not what the client holds now (the
 * note editor gives the text it started from).
 */
export function patchItem(path: string, fm: FrontmatterPatch, message: string, body?: string, from: Content | undefined = find(path)): Promise<boolean> {
  const others = namesakes(path);
  change([path], (items) => items.map((i) => (i.path === path ? { ...i, fm: applyPatch(i.fm, fm), body: body ?? i.body } : i)));
  if (!from) return Promise.resolve(false);
  return send([path], (merged) => {
    const { path: to, sha, content, ...rest } = resolve({ path, fm, body, from }, others, merged);
    return typeof content === 'string' || !sha ? api.commit([{ path: to, content }], message) : api.write({ path: to, sha, ...rest, message });
  });
}

/** Create one item. */
export function createItem(path: string, fm: Frontmatter, body: string, message: string): Promise<boolean> {
  const parsed = parseFile(serializeFile(fm, body));
  change([path], (items) => [...items, { path, type: String(fm.type), fm: parsed.fm, body: parsed.body, sha: '' }]);
  return send([path], () => api.create({ path, fm, body, message }));
}

/**
 * Several files in one commit. A change with `from` is made on top of what the
 * vault holds when its turn comes. `optimistic` updates the local items now.
 */
export function commitChanges(changes: Array<Change | FromChange>, message: string, optimistic: (items: Item[]) => Item[]): Promise<boolean> {
  const paths = changes.map((c) => c.path), others = paths.map(namesakes);
  change(paths, optimistic);
  return send(paths, (merged) => api.commit(changes.map((c, i) => ('from' in c ? resolve(c, others[i], merged) : c)), message));
}

/** Local item for an optimistic create inside a commit. */
export function localItem(path: string, text: string): Item {
  const { fm, body } = parseFile(text);
  return { path, type: typeof fm.type === 'string' ? fm.type : guessType(path), fm, body, sha: '' };
}

export const pathTaken = (path: string) => !!find(path);

/** Put files back as they were before a commit of the assistant, in batches the server accepts. */
export function undoChange(commit: string, paths: string[], text: string): Promise<boolean> {
  return enqueue(async () => {
    try {
      for (let i = 0; i < paths.length; i += UNDO_BATCH)
        applyResult(await api.undo(commit, paths.slice(i, i + UNDO_BATCH), `undo "${text.length > 80 ? text.slice(0, 77) + '…' : text}"`));
      wrote();
      toast('Undone.');
      return true;
    } catch (e) {
      await onWriteError(e);
      return false;
    }
  });
}

/** Record a refused link suggestion in knowledge/refused.json (merged on the server). */
export function refusePair(a: string, b: string, message: string): Promise<boolean> {
  return refuse((data) => addPair(data, a, b).data, { a, b }, message);
}

/** Record a paper suggestion Owner has read or does not want (DOI or OpenAlex id). */
export function refusePaper(key: string, message: string): Promise<boolean> {
  return refuse((data) => addPaper(data, key).data, { paper: key }, message);
}

function refuse(apply: (data: unknown) => Record<string, unknown>, what: { a: string; b: string } | { paper: string }, message: string): Promise<boolean> {
  const optimistic = apply(state.snap?.knowledge.refused ?? null);
  if (state.snap) set({ snap: { ...state.snap, knowledge: { ...state.snap.knowledge, refused: optimistic } } });
  return enqueue(async () => {
    try {
      const res = await api.refuse(what, message);
      const merged = { ...optimistic, pairs: res.pairs, ...(res.papers?.length ? { papers: res.papers } : {}) };
      if (state.snap) set({ snap: { ...state.snap, knowledge: { ...state.snap.knowledge, refused: merged } } });
      wrote();
      return true;
    } catch (e) {
      await onWriteError(e);
      return false;
    }
  });
}
