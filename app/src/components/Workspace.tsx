import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { fileHref, fileTitle } from '../lib/data';
import { saveFileBody } from '../lib/actions';
import { getState, toast } from '../store';
import { Icon } from './ui';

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
const dirty = (draft?: Draft) => draft && (draft.text !== draft.original || draft.conflict);

export function Workspace({ items, href, children }: { items: Item[]; href: string; children: ComponentChildren }) {
  const [paths, setPaths] = useState<string[]>([]);
  const [drafts, setDrafts] = useState(new Map<string, Draft>());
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
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);

  const save = async () => {
    if (busy) return;
    if (!dirty(draft)) return update(item.path);
    update(item.path, { ...draft, busy: true });
    if (await saveFileBody(item, text, base)) {
      update(item.path);
      toast('Saved to GitHub.');
      return;
    }
    const fresh = getState().snap?.items.find((i) => i.path === item.path);
    update(item.path, fresh && fresh.sha !== base ? { ...draft, base: fresh.sha, conflict: true } : draft);
  };
  const cancel = () => {
    if (!busy && (!dirty(draft) || confirm('Discard changes?'))) update(item.path);
  };
  return (
    <form class="note-editor" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {conflict && <p class="notice notice-soft">This file changed elsewhere. Save again to replace that version or cancel to read it.</p>}
      <textarea ref={ref} class="input note-textarea" aria-label={item.type === 'task' ? 'Task description' : 'Note text'}
        value={text} spellcheck readOnly={busy}
        onInput={(e) => update(item.path, { ...draft, text: e.currentTarget.value })}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
            e.preventDefault();
            void save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        }}
      />
      <div class="form-actions editor-actions">
        <button class="btn btn-accent" disabled={busy}>{busy ? 'Saving…' : conflict ? 'Replace on GitHub' : 'Save'}</button>
        <button type="button" class="btn btn-quiet" onClick={cancel} disabled={busy}>Cancel</button>
        <span class="muted small form-tip">Ctrl+S to save · Esc to close · [[Title]] to link</span>
      </div>
    </form>
  );
}
