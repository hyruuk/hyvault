import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { about } from '../alone/shell';
import type { Item } from '../../shared/types';
import { fileHref, fileTitle } from '../lib/data';
import { keepPhoto, saveFileBody } from '../lib/actions';
import { getState, toast } from '../store';
import { PhotoButton } from './PhotoButton';
import { Icon } from './ui';
import { Writer } from './Writer';

interface Draft {
  text: string;
  original: string;
  base: string;
  busy?: boolean;
  conflict?: boolean;
}

interface WorkspaceState {
  tabs: Item[];
  active?: Item;
  drafts: Map<string, Draft>;
  update: (path: string, draft?: Draft) => void;
  close: (item: Item) => void;
}

const WorkspaceContext = createContext<WorkspaceState | null>(null);
/** The app can change vault: each one keeps its own. */
const KEY = globalThis.hyvault ? `hyvault.drafts:${about(globalThis.hyvault).repo}` : 'hyvault.drafts';
/** Unsaved text survives a closed tab, on this device only. */
function keptDrafts(): Map<string, Draft> {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Draft>;
    return new Map(Object.entries(kept).filter(([, d]) => typeof d?.text === 'string' && typeof d.original === 'string' && typeof d.base === 'string')
      .map(([path, d]) => [path, { text: d.text, original: d.original, base: d.base, conflict: d.conflict === true }]));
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
  const tabs = useMemo(() => {
    const byPath = new Map(items.map((item) => [item.path, item]));
    return paths.flatMap((path) => byPath.get(path) ?? []);
  }, [paths, items]);
  const update = (path: string, draft?: Draft) => setDrafts((prev) => {
    const next = new Map(prev);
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
  return <WorkspaceContext.Provider value={{ tabs, active, drafts, update, close }}><div class="shell">{children}</div></WorkspaceContext.Provider>;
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

export function useEditor(item?: Item) {
  const { drafts, update } = useContext(WorkspaceContext)!;
  const draft = item && drafts.get(item.path);
  const edit = () => item && update(item.path, { text: item.body, original: item.body, base: item.sha });
  return { editing: !!draft, edit };
}

/** Editor state belongs to the workspace, so navigation never submits a draft. */
export function Editor({ item }: { item: Item }) {
  const { drafts, update } = useContext(WorkspaceContext)!;
  const draft = drafts.get(item.path)!;
  const { text, busy, conflict, base } = draft;
  const save = async () => {
    if (busy) return;
    if (!dirty(draft)) return update(item.path);
    update(item.path, { ...draft, busy: true });
    if (await saveFileBody(item, text, base)) {
      update(item.path);
      toast(getState().snap?.waiting ? 'Saved on this phone. It goes to GitHub with the next connection.' : 'Saved to GitHub.');
      return;
    }
    const fresh = getState().snap?.items.find((i) => i.path === item.path);
    update(item.path, fresh && fresh.sha !== base ? { ...draft, base: fresh.sha, conflict: true } : draft);
  };
  const insert = useRef<((text: string) => void) | null>(null);
  const photo = async (picture: string) => {
    const line = await keepPhoto(item, picture);
    if (!line) return;
    if (insert.current) insert.current(line);
    else update(item.path, { ...draft, text: `${text.trimEnd()}\n\n${line}\n`.trimStart() });
  };
  const cancel = () => {
    if (!busy && (!dirty(draft) || confirm('Discard changes?'))) update(item.path);
  };
  return (
    <form class="note-editor" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {conflict && <p class="notice notice-soft">This file changed elsewhere. Save again to put both together, or cancel to read it.</p>}
      <Writer text={text} source={item} busy={busy} autoFocus insert={insert} label={item.type === 'task' ? 'Task description' : 'Text'}
        onInput={(next) => update(item.path, { ...draft, text: next })} onSave={() => void save()} onCancel={cancel}>
        <div class="form-actions editor-actions">
          <button class="btn btn-accent" disabled={busy} title="Save (Ctrl+S)">{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" class="btn btn-quiet" onClick={cancel} disabled={busy} title="Cancel (Esc)">Cancel</button>
          <PhotoButton quiet onPhoto={photo} disabled={busy} />
        </div>
      </Writer>
    </form>
  );
}
