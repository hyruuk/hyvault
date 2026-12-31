import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { about } from '../alone/shell';
import type { Item } from '../../shared/types';
import { fileHref, fileTitle, linkResolver } from '../lib/data';
import { addPhoto, keepPhoto, saveFileBody, tickStep } from '../lib/actions';
import { another, movedTo } from '../../shared/merge';
import { guessType, uniquePath } from '../../shared/paths';
import { countSteps, setStep } from '../../shared/steps';
import { createItem, getState, pathTaken, toast } from '../store';
import { PhotoButton } from './PhotoButton';
import { Icon, Markdown } from './ui';
import { Writer } from './Writer';

interface Draft {
  text: string;
  original: string;
  /** the header of the file then: which note this is */
  fm?: Item['fm'];
  busy?: boolean;
  conflict?: boolean;
}

interface WorkspaceState {
  tabs: Item[];
  active?: Item;
  drafts: Map<string, Draft>;
  update: (path: string, draft?: Draft | ((now?: Draft) => Draft | undefined)) => void;
  locked: boolean;
  setLocked: (locked: boolean) => void;
  close: (item: Item) => void;
}

const WorkspaceContext = createContext<WorkspaceState | null>(null);
const LOCK = 'hyvault.locked';
const keptLock = () => {
  try { return localStorage.getItem(LOCK) === 'yes'; } catch { return false; }
};
/** The app can change vault: each one keeps its own. */
const KEY = globalThis.hyvault ? `hyvault.drafts:${about(globalThis.hyvault).repo}` : 'hyvault.drafts';
/** Unsaved text survives a closed tab, on this device only. */
function keptDrafts(): Map<string, Draft> {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Draft>;
    return new Map(Object.entries(kept).filter(([, d]) => typeof d?.text === 'string' && typeof d.original === 'string')
      .map(([path, d]) => [path, { text: d.text, original: d.original, fm: d.fm, conflict: d.conflict === true }]));
  } catch {
    return new Map();
  }
}
function keepDrafts(drafts: Map<string, Draft>) {
  const changed = [...drafts].filter(([, d]) => dirty(d)).map(([path, { busy: _, ...d }]) => [path, d]);
  try {
    if (changed.length) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
    else localStorage.removeItem(KEY);
  } catch { /* Kept until the page closes. */ }
}
/** The file at this path is the one that the draft is about. */
const isOf = (d: Draft, item: Item) => !d.fm || !another({ fm: d.fm, body: d.original }, item);
const hrefOf = (path: string, d: Draft) => fileHref({ path, type: typeof d.fm?.type === 'string' ? d.fm.type : guessType(path), fm: d.fm ?? {}, body: d.original, sha: '' });
const dirty = (draft?: Draft) => draft && (draft.text !== draft.original || draft.conflict);

export function Workspace({ items, href, children }: { items: Item[]; href: string; children: ComponentChildren }) {
  const [paths, setPaths] = useState<string[]>(() => [...keptDrafts().keys()]);
  const [drafts, setDrafts] = useState(keptDrafts);
  useEffect(() => keepDrafts(drafts), [drafts]);
  const active = useMemo(() => items.find((i) => fileHref(i) === href), [items, href]);
  useLayoutEffect(() => {
    if (active) setPaths((prev) => prev.includes(active.path) ? prev : [...prev, active.path]);
  }, [active?.path]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if ([...drafts.values()].some(dirty)) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [drafts]);
  // Files move while someone writes: the text follows its file.
  const opened = useRef(false);
  useEffect(() => {
    if (!items.length) return; // not read yet
    const next = new Map(drafts), went = new Map<string, Item>();
    for (const [path, d] of drafts) {
      if (d.busy) continue;
      const item = items.find((i) => i.path === path);
      if (item && isOf(d, item)) {
        // Saved just before the app was closed, which it had no time to note.
        if (!opened.current && d.text.trim() === item.body.trim()) next.delete(path);
        continue;
      }
      const to = d.fm && (d.fm.id ?? d.fm.created) !== undefined ? items.filter((i) => movedTo({ path, fm: d.fm! }, i)) : [];
      if (to.length !== 1 || next.has(to[0].path)) continue;
      next.delete(path);
      next.set(to[0].path, d);
      went.set(path, to[0]);
    }
    opened.current = true;
    if (next.size === drafts.size && !went.size) return;
    setDrafts(next);
    setPaths((prev) => [...new Set(prev.map((p) => went.get(p)?.path ?? p))]);
    for (const [path, item] of went) if (hrefOf(path, drafts.get(path)!) === href) location.hash = fileHref(item);
  }, [items]);
  const tabs = useMemo(() => {
    const byPath = new Map(items.map((item) => [item.path, item]));
    return paths.flatMap((path) => byPath.get(path) ?? []);
  }, [paths, items]);
  const [locked, setLock] = useState(keptLock);
  const setLocked = (on: boolean) => {
    setLock(on);
    try {
      if (on) localStorage.setItem(LOCK, 'yes');
      else localStorage.removeItem(LOCK);
    } catch { /* Until the page closes. */ }
  };
  const update: WorkspaceState['update'] = (path, change) => setDrafts((prev) => {
    const next = new Map(prev), draft = typeof change === 'function' ? change(prev.get(path)) : change;
    if (draft) next.set(path, draft);
    else next.delete(path);
    return next;
  });
  const close = (item: Item) => {
    const draft = drafts.get(item.path);
    if (draft?.busy || (dirty(draft) && !confirm(`Discard changes to “${fileTitle(item)}”?`))) return;
    update(item.path);
    setPaths((prev) => prev.filter((p) => p !== item.path));
    if (active?.path !== item.path) return;
    const at = tabs.indexOf(item);
    const neighbor = tabs[at + 1] ?? tabs[at - 1];
    location.hash = neighbor ? fileHref(neighbor) : href.split('/').slice(0, 2).join('/');
  };
  return <WorkspaceContext.Provider value={{ tabs, active, drafts, update, close, locked, setLocked }}><div class="shell">{children}</div></WorkspaceContext.Provider>;
}

export function OpenFiles() {
  const { tabs, active, drafts, close } = useContext(WorkspaceContext)!;
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const dismiss = (e: Event) => {
      if (el.open && !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [!!tabs.length]);
  useLayoutEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [active?.path]);
  if (!tabs.length) return null;
  return (
    <details class="open-files" ref={ref} onKeyDown={(e) => {
      if (e.key === 'Escape' && ref.current?.open) {
        e.preventDefault();
        ref.current.open = false;
        ref.current.querySelector('summary')?.focus();
      }
    }}>
      <summary aria-label="Open files" title="Open files">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
          <rect x="6" y="3" width="11" height="12" rx="1" /><path d="M3 6v11h11" />
        </svg>
        {[...drafts.values()].some(dirty) && <span class="nav-mark" aria-label="Unsaved changes" />}
      </summary>
      <div class="file-menu">
        {[...tabs].reverse().map((item) => (
          <div key={item.path} class="file-tab">
            <a href={fileHref(item)} aria-current={item === active ? 'page' : undefined} title={item.path}
              onClick={() => { if (ref.current) ref.current.open = false; }}>
              {dirty(drafts.get(item.path)) && <span aria-label="Unsaved changes">● </span>}
              {fileTitle(item)}
            </a>
            <button type="button" onClick={() => close(item)} aria-label={`Close ${fileTitle(item)}`}><Icon name="close" size={13} /></button>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Something was typed in this file and not saved yet. */
export function useWritten(item?: Item) {
  const { drafts } = useContext(WorkspaceContext)!;
  return !!item && drafts.has(item.path);
}

const WRITE = 'hyvault:write';
/** Put the cursor in the text of the open page. */
export const writeHere = () => dispatchEvent(new Event(WRITE));

/** Texts that were being written when their file was deleted elsewhere. */
export function LostDrafts() {
  const { drafts, update } = useContext(WorkspaceContext)!;
  const { snap } = getState();
  const lost = [...drafts].filter(([path, d]) => !d.busy && dirty(d) && !snap?.items.some((i) => i.path === path && isOf(d, i)));
  const back = async (path: string, d: Draft) => {
    update(path, { ...d, busy: true });
    const to = uniquePath(path, pathTaken), name = path.slice(path.lastIndexOf('/') + 1).replace(/[.]md$/, '');
    if (!await createItem(to, d.fm ?? { type: guessType(path) }, d.text, `bring back "${name}"`)) return update(path, d);
    update(path);
    location.hash = hrefOf(to, d);
  };
  return <>{lost.map(([path, d]) => (
    <p key={path} class="notice notice-soft">
      “{path.slice(path.lastIndexOf('/') + 1).replace(/[.]md$/, '')}” was deleted elsewhere while you were writing in it.{' '}
      <button type="button" class="link-btn" onClick={() => void back(path, d)}>Bring it back with your text</button>{' · '}
      <button type="button" class="link-btn" onClick={() => { if (confirm('Discard your text?')) update(path); }}>Discard</button>
    </p>
  ))}</>;
}

/** Text is written where it is read. The lock keeps this device to reading. */
export function LockButton({ item }: { item: Item }) {
  const { drafts, locked, setLocked } = useContext(WorkspaceContext)!;
  const written = drafts.has(item.path);
  const label = written ? 'Save or cancel before you lock the text' : locked ? 'Unlock the text to write in it' : 'Lock the text, to read only';
  return (
    <button type="button" class="btn btn-quiet btn-icon note-lock" aria-pressed={locked} aria-label={label} title={label} disabled={written} onClick={() => setLocked(!locked)}>
      <Icon name={locked ? 'lock' : 'unlock'} size={17} />
    </button>
  );
}

/** A photo at the end of a file: saved at once, or with the text being written. */
export function AddPhoto({ item }: { item: Item }) {
  const { drafts, update } = useContext(WorkspaceContext)!;
  const add = async (picture: string) => {
    if (!drafts.has(item.path)) return addPhoto(item, picture);
    const line = await keepPhoto(item, picture);
    if (line) update(item.path, (d) => ({ ...(d ?? { original: item.body, fm: item.fm }), text: `${(d?.text ?? item.body).trimEnd()}\n\n${line}\n`.trimStart() }));
  };
  return <PhotoButton onPhoto={add} />;
}

/**
 * The text of a file, written where it is read. What is typed belongs to the
 * workspace, so navigation never loses it nor submits it.
 */
export function Text({ item, class: cls, placeholder, onMissing }: { item: Item; class: string; placeholder: string; onMissing?: (title: string) => void }) {
  const { drafts, update, locked, setLocked } = useContext(WorkspaceContext)!;
  const items = getState().snap?.items ?? [];
  const resolve = useMemo(() => linkResolver(items, item), [items, item]);
  const [focus, setFocus] = useState(0);
  const draft = drafts.get(item.path);
  const busy = !!draft?.busy, text = draft?.text ?? item.body;
  useEffect(() => {
    const write = () => { setLocked(false); setFocus((n) => n + 1); };
    addEventListener(WRITE, write);
    return () => removeEventListener(WRITE, write);
  }, []);
  const write = (next: string) => update(item.path, (d) => {
    const from = d ?? { original: item.body, fm: item.fm };
    return next === from.original && !d?.busy && !d?.conflict ? undefined : { ...from, text: next };
  });
  const save = async () => {
    if (busy || !draft) return;
    const { original, fm = item.fm } = draft;
    update(item.path, { ...draft, busy: true });
    const saved = await saveFileBody(item, text, { fm, body: original });
    // Words typed meanwhile start from the text that was sent.
    if (saved) {
      update(item.path, (d) => (d && d.text !== text ? { text: d.text, original: text, fm } : undefined));
      toast(getState().snap?.waiting ? 'Saved on this phone. It goes to GitHub with the next connection.' : 'Saved to GitHub.');
      return;
    }
    const fresh = getState().snap?.items.find((i) => i.path === item.path);
    // The text it started from stays: the next save still knows what each side wrote.
    update(item.path, (d) => ({ ...(d ?? draft), busy: false, conflict: !!fresh && fresh.body !== original }));
  };
  // A finger is done with the keyboard then. On a computer, one goes on writing.
  const done = () => { if (matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur(); };
  const cancel = () => {
    if (busy || !confirm('Discard changes?')) return;
    update(item.path);
    done();
  };
  const insert = useRef<((text: string) => void) | null>(null);
  const photo = async (picture: string) => {
    const line = await keepPhoto(item, picture);
    if (!line) return;
    if (insert.current) insert.current(line);
    else write(`${text.trimEnd()}\n\n${line}\n`.trimStart());
  };
  // A step is saved as soon as it is ticked, unless the text around it is being written.
  const onStep = (at: number, done: boolean) => {
    if (draft || item.body.includes('\r')) return false;
    const index = countSteps(item.body.slice(0, at)), next = setStep(item.body, index, done);
    if (next === undefined || next.slice(0, at) !== item.body.slice(0, at)) return false;
    void tickStep(item, index, done);
    return true;
  };
  const reading = (onStep?: (index: number, done: boolean) => void) => (
    <div onClick={(e) => {
      const missing = (e.target as HTMLElement).closest<HTMLElement>('.wikilink.is-missing')?.dataset.target;
      if (missing) onMissing?.(missing);
    }}>
      {item.body.trim() ? <Markdown text={item.body} path={item.path} resolve={resolve} class={cls} onStep={onStep} /> : <p class="muted text-empty">Nothing written yet.</p>}
    </div>
  );
  if (locked && !draft) return reading((index, done) => void tickStep(item, index, done));
  return (
    <form class="note-editor" onSubmit={(e) => { e.preventDefault(); void save(); done(); }}>
      {draft?.conflict && <p class="notice notice-soft">This file changed elsewhere. Save again to put both together, or cancel to read it.</p>}
      <Writer key={item.path} page={cls} path={item.path} text={text} source={item} focus={focus} insert={insert} placeholder={placeholder}
        label={item.type === 'task' ? 'Task description' : 'Text'} onStep={onStep} onMissing={onMissing} loading={draft ? undefined : reading()}
        onInput={write} onSave={() => void save()} onCancel={() => (document.activeElement as HTMLElement | null)?.blur()}>
        <div class="editor-actions">
          <PhotoButton quiet onPhoto={photo} disabled={busy} />
          {draft && <>
            <button type="button" class="btn btn-quiet editor-cancel" onClick={cancel} disabled={busy} aria-label="Cancel" title="Cancel"><Icon name="close" size={17} /><span>Cancel</span></button>
            <button class="btn btn-accent editor-save" disabled={busy} title="Save (Ctrl+S)">{busy ? 'Saving…' : 'Save'}</button>
          </>}
        </div>
      </Writer>
    </form>
  );
}
