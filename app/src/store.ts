// App state: the snapshot plus optimistic writes.
//
// Every write goes through one queue, so writes to the same file never race
// and each one is sent with the latest blob sha. The UI changes at once; on a
// conflict (409) the snapshot is reloaded and a calm notice is shown.

import { useEffect, useReducer } from 'preact/hooks';
import { UNDO_BATCH } from '../shared/changes';
import { nowIn } from '../shared/dates';
import { applyPatch, parseFile, serializeFile, type Frontmatter, type FrontmatterPatch } from '../shared/frontmatter';
import { guessType } from '../shared/paths';
import { addPair, addPaper } from '../shared/refused';
import type { Change, Item, Snapshot, WriteResponse } from '../shared/types';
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

/** Nothing was lost, but the owner may want to choose. */
function tellBoth(path: string) {
  const item = find(path);
  if (item) toast(`“${shortTitle(fileTitle(item))}” also changed elsewhere. Both versions are in it.`, 9000, { href: fileHref(item), label: 'Read' });
}

function applyResult(res: WriteResponse) {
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
  for (const { path, both } of res.merged ?? []) if (both) tellBoth(path);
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
    for (const path of snap.both ?? []) tellBoth(path);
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

/**
 * Patch one item's frontmatter (and body). Resolves true when saved.
 * `expectSha`: the blob the change was made from (the note editor sends the
 * sha it started from, so a change made elsewhere meanwhile is never
 * overwritten); by default the latest sha the client holds.
 */
export function patchItem(path: string, fm: FrontmatterPatch, message: string, body?: string, expectSha?: string): Promise<boolean> {
  change([path], (items) => items.map((i) => (i.path === path ? { ...i, fm: applyPatch(i.fm, fm), body: body ?? i.body } : i)));
  return enqueue(async () => {
    const cur = find(path);
    if (!cur) return false;
    try {
      applyResult(await api.write({ path, fm, body, sha: expectSha ?? cur.sha, message }));
      wrote();
      return true;
    } catch (e) {
      await onWriteError(e, [path]);
      return false;
    }
  });
}

/** Create one item. */
export function createItem(path: string, fm: Frontmatter, body: string, message: string): Promise<boolean> {
  const parsed = parseFile(serializeFile(fm, body));
  change([path], (items) => [...items, { path, type: String(fm.type), fm: parsed.fm, body: parsed.body, sha: '' }]);
  return enqueue(async () => {
    try {
      applyResult(await api.create({ path, fm, body, message }));
      wrote();
      return true;
    } catch (e) {
      await onWriteError(e, [path]);
      return false;
    }
  });
}

/** A change sent with the sha the client holds when the job runs (a patch, or `content: null` to delete). */
export type LazyChange = Change | { path: string; fm?: FrontmatterPatch; body?: string; content?: null; latestSha: true };

/**
 * Several files in one commit. `latestSha` changes are sent with the sha the
 * client holds when the job runs. `optimistic` updates the local items now.
 */
export function commitChanges(changes: LazyChange[], message: string, optimistic: (items: Item[]) => Item[]): Promise<boolean> {
  // a file the optimistic update removes (a delete) keeps the sha held now
  const held = new Map(changes.map((c) => [c.path, find(c.path)?.sha]));
  const paths = changes.map((c) => c.path);
  change(paths, optimistic);
  return enqueue(async () => {
    const resolved: Change[] = changes.map((c) => {
      if ('latestSha' in c) {
        const { latestSha: _, ...rest } = c;
        return { ...rest, sha: find(c.path)?.sha ?? held.get(c.path) };
      }
      return c;
    });
    try {
      applyResult(await api.commit(resolved, message));
      wrote();
      return true;
    } catch (e) {
      await onWriteError(e, paths);
      return false;
    }
  });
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
