import { OWNER_ID, AGENT_ID, AGENT_NAME, CODE_NAME } from '../roles';
// One note: rendered Markdown with clickable [[links]], its frontmatter shown
// discreetly, backlinks, related notes and theme; edit the body in place.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { AskFile } from '../components/AskFile';
import { Backlinks } from '../components/Backlinks';
import { Related } from '../components/Related';
import { PhotoButton } from '../components/PhotoButton';
import { Markdown, ThemeDot, useDark } from '../components/ui';
import { themeColor } from '../lib/color';
import { Editor, useEditor } from '../components/Workspace';
import { fileHref, linkResolver, noteIndex, projectsBySlug, projectTitle } from '../lib/data';
import { addPhoto, tickStep } from '../lib/actions';
import { fullDate } from '../lib/format';
import { readKnowledge, themesOfNote } from '../lib/knowledge';
import { KIND_ONE, kindOf, noteTitleOf, subfolderOf, tagsOf } from '../lib/links';
import { clock, getState, useStore } from '../store';
import { startGrow, startNewNote } from './Notes';

const SOURCE: Record<string, string> = { [AGENT_ID]: `dictated to ${AGENT_NAME}`, app: 'written in the app', [OWNER_ID]: 'written by you', migration: 'imported from Obsidian', action: 'GitHub' };

export function NoteReader({ path }: { path: string }) {
  const s = useStore();
  const items = s.snap!.items;
  const index = noteIndex(items);
  const note = index.byPath.get(path);
  const { editing, edit } = useEditor(note);
  const dark = useDark();
  const [asking, setAsking] = useState(false);
  const askButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (note) document.title = `${noteTitleOf(note)} · hyvault`;
  }, [note?.path]);

  if (!note) {
    return (
      <div class="note-missing">
        <a class="back" href="#/notes">
          ← Notes
        </a>
        <h1>Note not found</h1>
        <p class="muted">It may have been renamed or moved. {s.loading ? 'Refreshing…' : ''}</p>
      </div>
    );
  }

  const kind = kindOf(note);
  const sub = subfolderOf(note);
  const title = noteTitleOf(note);
  const k = readKnowledge(s.snap!.knowledge);
  const themes = themesOfNote(k).get(note.path) ?? [];

  return (
    <article class="note-page">
      <div class="note-main">
        <nav class="note-crumbs" aria-label="Path">
          <a class="back" href="#/notes">
            Notes
          </a>
          <span aria-hidden="true">›</span>
          <span>{KIND_ONE[kind] ?? kind}</span>
          {sub && (
            <>
              <span aria-hidden="true">›</span>
              <span>{sub === 'admin' ? 'Admin' : sub}</span>
            </>
          )}
        </nav>
        <header class="note-head">
          <h1 class="note-title">{title}</h1>
          {!editing && (
            <div class="note-head-actions">
              {kind === 'fleeting' && (
                <button type="button" class="btn btn-sm btn-primary-soft" onClick={() => startGrow(note)} title="Write a permanent note from this idea">
                  Develop
                </button>
              )}
              <PhotoButton onPhoto={(picture) => addPhoto(note, picture)} />
              <button type="button" class="btn btn-sm note-edit-btn" onClick={edit} title="Edit (e)" aria-keyshortcuts="e">
                Edit
              </button>
            </div>
          )}
        </header>
        <NoteMeta note={note} />
        <button type="button" class="link-btn note-comment" ref={askButton} aria-expanded={asking} onClick={() => setAsking(!asking)}>
          Comment to {AGENT_NAME}
        </button>
        {asking && <AskFile item={note} onClose={() => { setAsking(false); askButton.current?.focus(); }} />}
        {editing ? <Editor item={note} /> : <Body note={note} items={items} onEdit={edit} />}
      </div>
      <aside class="note-aside" aria-label="Related">
        <Backlinks item={note} items={items} />
        <Related note={note} />
        {themes.length > 0 && (
          <section class="aside-block">
            <h2 class="aside-title">{themes.length > 1 ? 'Themes' : 'Theme'}</h2>
            {themes.map((t) => (
              <a key={t.id} class="theme-link" href={`#/themes/${encodeURIComponent(t.id)}`}>
                <ThemeDot color={themeColor(k.themes!.indexOf(t), dark)} />
                {t.label}
              </a>
            ))}
            <a class="aside-quiet" href={`#/graph/${encodeURIComponent(note.path)}`}>
              View in graph
            </a>
          </section>
        )}
      </aside>
    </article>
  );
}

function NoteMeta({ note }: { note: Item }) {
  const today = clock().date;
  const fm = note.fm;
  const created = typeof fm.created === 'string' ? fm.created : '';
  const updated = typeof fm.updated === 'string' ? fm.updated : '';
  const tags = tagsOf(note);
  const source = fm.author === AGENT_ID ? `an idea of ${AGENT_NAME}’s` : typeof fm.source === 'string' ? (SOURCE[fm.source] ?? (fm.source.startsWith('code') ? CODE_NAME : fm.source)) : '';
  const doi = typeof fm.doi === 'string' ? fm.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '') : '';
  const url = typeof fm.url === 'string' && /^https?:\/\//.test(fm.url) ? fm.url : '';
  const zotero = typeof fm.zotero === 'string' && fm.zotero.startsWith('zotero://') ? fm.zotero : '';
  const projectFile = projectsBySlug(getState().snap!.items).get(String(fm.project));
  const project = typeof fm.project === 'string' ? projectTitle(projectsBySlug(getState().snap!.items), fm.project) : undefined;
  const fullTitle = typeof fm.title === 'string' && fm.title !== noteTitleOf(note) ? fm.title : '';

  return (
    <div class="note-meta">
      {fullTitle && <p class="note-fulltitle">{fullTitle}</p>}
      <p class="note-meta-line">
        {created && <span>{`Created ${fullDate(created, today)}`}</span>}
        {updated && updated.slice(0, 10) !== created.slice(0, 10) && <span>{`edited ${fullDate(updated, today)}`}</span>}
        {source && <span>{source}</span>}
        {project && <span>project {projectFile ? <a href={fileHref(projectFile)}>{project}</a> : project}</span>}
      </p>
      {(tags.length > 0 || doi || url || zotero || typeof fm.citekey === 'string') && (
        <p class="note-meta-line note-meta-links">
          {tags.map((t) => (
            <span class="tag tag-static" key={t}>
              #{t}
            </span>
          ))}
          {typeof fm.citekey === 'string' && <code class="citekey">@{fm.citekey}</code>}
          {doi && (
            <a href={`https://doi.org/${doi}`} target="_blank" rel="noopener noreferrer">
              doi:{doi}
            </a>
          )}
          {url && !(doi && url.includes(doi)) && (
            <a href={url} target="_blank" rel="noopener noreferrer">
              {url
                .replace(/^https?:\/\/(www\.)?/, '')
                .replace(/\/$/, '')
                .slice(0, 48)}
            </a>
          )}
          {zotero && <a href={zotero}>Open in Zotero</a>}
        </p>
      )}
    </div>
  );
}

function Body({ note, items, onEdit }: { note: Item; items: Item[]; onEdit: () => void }) {
  const resolve = useMemo(() => linkResolver(items, note), [items, note]);
  if (!note.body.trim()) {
    return (
      <p class="empty note-empty">
        Empty note.{' '}
        <button type="button" class="link-btn" onClick={onEdit}>
          Write
        </button>
      </p>
    );
  }
  const onClick = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest('.wikilink.is-missing') as HTMLElement | null;
    if (!el) return;
    const t = el.dataset.target ?? '';
    if (t && confirm(`No note called “${t}” yet. Create it?`)) startNewNote(t);
  };
  return (
    <div onClick={onClick}>
      <Markdown text={note.body} path={note.path} resolve={resolve} class="note-body" onStep={(index, done) => tickStep(note, index, done)} />
    </div>
  );
}
