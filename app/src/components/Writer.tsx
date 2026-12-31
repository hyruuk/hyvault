// Where text is written: the live Markdown editor, loaded on first use. Until
// it is there, or if it cannot be loaded, a plain text field does the job.

import type { ComponentChildren, FunctionComponent } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { slugOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { byType, fileTitle, linkResolver, noteIndex } from '../lib/data';
import { KIND_ONE, kindOf, noteDate } from '../lib/links';
import type { LinkChoice } from '../lib/live';
import { getState } from '../store';
import type { LiveTextProps } from './LiveText';
import { AutoTextarea } from './ui';

type Editor = FunctionComponent<LiveTextProps>;
let loaded: Editor | undefined;
let loading: Promise<Editor | undefined> | undefined;
/** Fetch the editor ahead of time, so that it opens at once. */
export function loadEditor() {
  loading ??= import('./LiveText').then((m) => (loaded = m.default), () => (loading = undefined));
  return loading;
}

/** What `[[` offers: notes, latest first, then projects and open tasks. */
export function linkList(items: Item[]): LinkChoice[] {
  const notes = [...noteIndex(items).notes].sort((a, b) => noteDate(b).localeCompare(noteDate(a)));
  const open = byType(items, 'task').filter((t) => t.fm.status !== 'done' && t.fm.status !== 'dropped');
  return [
    ...notes.map((n) => ({ title: fileTitle(n), target: fileTitle(n), detail: KIND_ONE[kindOf(n)] ?? 'Note' })),
    ...byType(items, 'project').map((p) => ({ title: fileTitle(p), target: slugOf(p.path), detail: 'Project' })),
    ...open.map((t) => ({ title: fileTitle(t), target: slugOf(t.path), detail: 'Task' })),
  ];
}

/** `loading`: shown until the editor is there, and if it cannot be. */
export function Writer({ source, loading: before, ...props }: Omit<LiveTextProps, 'resolve' | 'links'> & { source?: Item; loading?: ComponentChildren }) {
  const [Live, setLive] = useState<Editor | undefined>(() => loaded);
  const [failed, setFailed] = useState(false);
  const items = getState().snap?.items ?? [];
  const resolve = useMemo(() => linkResolver(items, source), [items, source]);
  useEffect(() => {
    let here = true;
    if (!Live) void loadEditor().then((editor) => here && (editor ? setLive(() => editor) : setFailed(true)));
    return () => { here = false; };
  }, []);
  if (Live) return <Live {...props} resolve={resolve} links={() => linkList(getState().snap?.items ?? [])} />;
  if (before) return <>{before}</>;
  if (!failed) return <div class="input live-text is-loading" aria-busy="true">{props.text}</div>;
  return (
    <div class="note-textarea" onKeyDown={(e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault();
        e.stopPropagation();
        props.onSave();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        props.onCancel();
      }
    }}>
      <AutoTextarea label={props.label} value={props.text} onInput={props.onInput} placeholder={props.placeholder} disabled={props.busy} rows={8} />
      {props.children && <div class="live-bar">{props.children}</div>}
    </div>
  );
}
