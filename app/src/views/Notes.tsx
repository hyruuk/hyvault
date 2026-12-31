// Notes: the list (by kind and theme subfolder, tag filter, instant search)
// and, at #/notes/<path>, the reader (views/Note.tsx).

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { AutoTextarea, Empty, Icon, PageHeader, ThemeDot, useDark } from '../components/ui';
import { createNote } from '../lib/actions';
import { themeColor } from '../lib/color';
import { noteIndex } from '../lib/data';
import { noteWhen, plural } from '../lib/format';
import { centralNotes, isResearchTheme, readKnowledge, type Knowledge } from '../lib/knowledge';
import { groupNotes, KIND_LABEL, kindOf, noteDate, noteHref, noteTitleOf, subfolderOf, tagCounts, tagsOf, type NoteIndex } from '../lib/links';
import { buildSearch, search, type Hit, type SearchDoc } from '../lib/search';
import { noteExcerpt } from '../lib/text';
import { clock, useStore } from '../store';
import { NoteReader } from './Note';
import { Reading } from './Reading';

// list state survives a visit to a note and back
const memory = { q: '', kind: '', tag: '', scroll: 0 };

interface NewNoteInit {
  kind?: string;
  title?: string;
  text?: string;
  /** “Faire grandir”: the idea the permanent note grows from, shown for reference */
  from?: { title: string; text: string };
}
let pendingNew: NewNoteInit | null = null;

/** Open the "new note" form with a title (e.g. from an unresolved [[link]]). */
export function startNewNote(title: string) {
  pendingNew = { title };
  location.hash = '#/notes';
}

/**
 * “Faire grandir” an idea: a new permanent note, linking back to the idea
 * (“Issue de : [[Titre]]”), with the idea's text shown below for reference.
 */
export function startGrow(idea: Item) {
  const title = noteTitleOf(idea);
  pendingNew = { kind: 'permanent', title: '', text: `\n\nIssue de : [[${title}]]`, from: { title, text: idea.body.replace(/\n#{1,6}\s*Liens\s*\n[\s\S]*$/i, '').trim() } };
  memory.scroll = 0;
  location.hash = '#/notes';
}

/** Kinds in the filter row; personal notes have their own quiet filter. */
const FILTER_KINDS = ['fleeting', 'permanent', 'literature', 'draft', 'reference'] as const;
const isPersonal = (n: Item) => kindOf(n) === 'personal';

export function Notes({ sub }: { sub: string }) {
  if (sub === "reading") return <Reading />;
  if (sub) return <NoteReader key={sub} path={safeDecode(sub)} />;
  return <NotesList />;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

let docsCache: { items: Item[]; docs: SearchDoc[] } | null = null;
function searchDocs(items: Item[], notes: Item[]): SearchDoc[] {
  if (docsCache?.items !== items) docsCache = { items, docs: buildSearch(notes) };
  return docsCache.docs;
}

const SUB_LABEL: Record<string, string> = { admin: 'Admin' };
const subLabel = (s: string) => SUB_LABEL[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

function NotesList() {
  const s = useStore();
  const items = s.snap!.items;
  const index = noteIndex(items);
  const today = clock().date;
  const [q, setQ] = useState(memory.q);
  const [kind, setKind] = useState(memory.kind);
  const [tag, setTag] = useState(memory.tag);
  const [creating, setCreating] = useState<NewNoteInit | null>(pendingNew);
  const k = useMemo(() => readKnowledge(s.snap!.knowledge), [s.snap!.knowledge]);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const fresh = pendingNew;
    pendingNew = null;
    if (memory.scroll && !fresh) requestAnimationFrame(() => window.scrollTo(0, memory.scroll));
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === '/' && !(t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    addEventListener('keydown', onKey);
    return () => {
      memory.scroll = window.scrollY;
      removeEventListener('keydown', onKey);
    };
  }, []);
  useEffect(() => {
    Object.assign(memory, { q, kind, tag });
  }, [q, kind, tag]);

  const notes = index.notes;
  // the default view leaves personal notes out (their own “Perso” filter shows them)
  const filtered = useMemo(() => notes.filter((n) => (kind ? kindOf(n) === kind : !isPersonal(n)) && (!tag || tagsOf(n).includes(tag))), [notes, kind, tag]);
  const docs = searchDocs(items, notes);
  const hits = useMemo(() => {
    if (!q.trim()) return null;
    // search finds every note (personal ones too) unless a kind is chosen
    const allowed = new Set(notes.filter((n) => (!kind || kindOf(n) === kind) && (!tag || tagsOf(n).includes(tag))).map((n) => n.path));
    return search(docs, q, 200).filter((h) => allowed.has(h.item.path));
  }, [docs, q, notes, kind, tag]);
  const groups = useMemo(() => groupNotes(filtered), [filtered]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of notes) m.set(kindOf(n), (m.get(kindOf(n)) ?? 0) + 1);
    return m;
  }, [notes]);
  const kinds = FILTER_KINDS.filter((x) => counts.has(x)).map((x) => [x, counts.get(x)!] as const);
  const tags = useMemo(() => tagCounts(kind ? notes.filter((n) => kindOf(n) === kind) : notes.filter((n) => !isPersonal(n))), [notes, kind]);

  return (
    <>
      <PageHeader title="Notes" lead="Your ideas, reading notes, drafts and personal notes.">
        <a class="btn btn-sm" href="#/notes/reading">Reading log</a>
        <button type="button" class="btn btn-accent btn-sm notes-new" onClick={() => setCreating(creating === null ? {} : null)} aria-expanded={creating !== null}>
          <Icon name="plus" size={16} />
          New note
        </button>
      </PageHeader>

      {creating !== null && <NewNote init={creating} onDone={() => setCreating(null)} />}

      <div class="notes-tools">
        <div class="search-row">
          <label class="search">
            <span class="sr-only">Search notes</span>
            <svg class="search-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4 4" />
            </svg>
            <input
              ref={searchRef}
              class="input search-input"
              type="search"
              placeholder="Search…"
              value={q}
              onInput={(e) => setQ((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQ('');
                if (e.key === 'Enter' && hits?.length) location.hash = noteHref(hits[0].item.path);
              }}
            />
            <kbd class="search-key" aria-hidden="true">
              /
            </kbd>
          </label>
          {tags.length > 0 && (
            <label class="tag-filter">
              <span class="sr-only">Tag</span>
              <select class={`input input-sm${tag ? ' is-set' : ''}`} value={tag} onChange={(e) => setTag((e.target as HTMLSelectElement).value)}>
                <option value="">Tags</option>
                {tags.map(([t, n]) => (
                  <option key={t} value={t}>
                    #{t} ({n})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div class="filters">
          <div class="seg" role="group" aria-label="Note type">
            <button type="button" class="seg-btn" aria-pressed={!kind} onClick={() => setKind('')}>
              Themes
            </button>
            {kinds.map(([x, n]) => (
              <button type="button" class="seg-btn" key={x} aria-pressed={kind === x} onClick={() => setKind(kind === x ? '' : x)}>
                {KIND_LABEL[x] ?? x}
                <span class="seg-n">{n}</span>
              </button>
            ))}
          </div>
          {counts.has('personal') && (
            <button type="button" class="seg-btn seg-quiet" aria-pressed={kind === 'personal'} onClick={() => setKind(kind === 'personal' ? '' : 'personal')}>
              Personal
            </button>
          )}
        </div>
      </div>

      {notes.length === 0 ? (
        <Empty>No notes yet.</Empty>
      ) : hits ? (
        <Results hits={hits} q={q} today={today} />
      ) : filtered.length === 0 ? (
        <Empty>No notes match these filters.</Empty>
      ) : !kind && !tag ? (
        <ThemesOverview index={index} k={k} notes={filtered} today={today} onTag={setTag} />
      ) : (
        groups.map((g) => (
          <section class="note-group" key={g.kind} aria-label={g.label}>
            {!kind && <h2 class="group-title">{g.label}</h2>}
            {g.subgroups.map((sg) => (
              <div class="note-sub" key={sg.name}>
                {sg.name && <h3 class="note-sub-title">{subLabel(sg.name)}</h3>}
                <NoteRows notes={sg.notes} today={today} hideSub onTag={setTag} />
              </div>
            ))}
          </section>
        ))
      )}
    </>
  );
}

/**
 * The entry of the notes: the themes (light Zettelkasten), each with
 * its most connected notes, then the notes not in a theme yet, newest first.
 */
function ThemesOverview({ index, k, notes, today, onTag }: { index: NoteIndex; k: Knowledge; notes: Item[]; today: string; onTag: (t: string) => void }) {
  const dark = useDark();
  const [all, setAll] = useState(false);
  const themes = (k.themes ?? []).map((t, i) => ({ t, color: themeColor(i, dark) })).filter(({ t }) => !!t.tag || isResearchTheme(t, index));
  const inTheme = new Set(themes.flatMap(({ t }) => t.notes));
  const loose = notes.filter((n) => !inTheme.has(n.path)).sort((a, b) => noteDate(b).localeCompare(noteDate(a)));
  return (
    <>
      {themes.length > 0 && (
        <section class="note-group" aria-labelledby="ng-themes">
          <h2 class="group-title" id="ng-themes">
            Themes
          </h2>
          <div class="theme-blocks">
            {themes.map(({ t, color }) => {
              const central = centralNotes(t, index).filter((n) => !isPersonal(n));
              if (!central.length) return null;
              return (
                <section class="theme-block" key={t.id} aria-labelledby={`tb-${t.id}`}>
                  <div class="theme-block-head">
                    <h3 id={`tb-${t.id}`}>
                      <ThemeDot color={color} />
                      {t.label}
                    </h3>
                    <a class="link-btn" href={`#/themes/${encodeURIComponent(t.id)}`}>
                      {plural(central.length, 'note', 'notes')}
                    </a>
                  </div>
                  <NoteRows notes={central.slice(0, 4)} today={today} onTag={onTag} compact />
                </section>
              );
            })}
          </div>
        </section>
      )}
      {loose.length > 0 && (
        <section class="note-group" aria-labelledby="ng-loose">
          <div class="note-group-head">
            <h2 class="group-title" id="ng-loose">
              {themes.length ? 'Not yet grouped' : 'Recent'}
            </h2>
            {loose.length > 6 && (
              <button type="button" class="link-btn" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : 'Show all'}
              </button>
            )}
          </div>
          <NoteRows notes={all ? loose : loose.slice(0, 6)} today={today} onTag={onTag} />
        </section>
      )}
    </>
  );
}

function NoteRows({ notes, today, hideSub, onTag, compact }: { notes: Item[]; today: string; hideSub?: boolean; onTag: (t: string) => void; compact?: boolean }) {
  return (
    <ul class={`note-rows${compact ? ' is-compact' : ''}`}>
      {notes.map((n) => {
        const sub = subfolderOf(n);
        const tags = tagsOf(n);
        const ex = compact ? '' : noteExcerpt(n.body, 140);
        return (
          <li key={n.path} class="note-row">
            <a class="note-row-link" href={noteHref(n.path)}>
              <span class="note-row-title">{noteTitleOf(n)}</span>
              {ex && <span class="note-row-excerpt">{ex}</span>}
            </a>
            <span class="note-row-meta">
              {!hideSub && sub && <span>{subLabel(sub)}</span>}
              <span>{noteWhen(noteDate(n), today)}</span>
              {tags.slice(0, 3).map((t) => (
                <button type="button" class="tag" key={t} onClick={() => onTag(t)}>
                  #{t}
                </button>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Results({ hits, q, today }: { hits: Hit[]; q: string; today: string }) {
  if (!hits.length) return <Empty>No results for “{q.trim()}”.</Empty>;
  return (
    <>
      <p class="results-note">{hits.length === 1 ? '1 note' : `${hits.length} notes`}</p>
      <ul class="note-rows">
        {hits.map((h) => (
          <li key={h.item.path} class="note-row">
            <a class="note-row-link" href={noteHref(h.item.path)}>
              <span class="note-row-title">{h.title}</span>
              {h.snippet && <Snippet text={h.snippet.text} marks={h.snippet.marks} />}
            </a>
            <span class="note-row-meta">
              <span>{KIND_LABEL[kindOf(h.item)] ?? kindOf(h.item)}</span>
              <span>{noteWhen(noteDate(h.item), today)}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Snippet({ text, marks }: { text: string; marks: Array<[number, number]> }) {
  const parts: preact.ComponentChildren[] = [];
  let at = 0;
  marks.forEach(([a, b], i) => {
    if (a > at) parts.push(text.slice(at, a));
    parts.push(<mark key={i}>{text.slice(a, b)}</mark>);
    at = b;
  });
  parts.push(text.slice(at));
  return <span class="note-row-excerpt">{parts}</span>;
}

// ------------------------------------------------------------------ new note

const NEW_KINDS: Array<[string, string]> = [
  ['fleeting', 'Idea'],
  ['permanent', 'Permanent'],
  ['draft', 'Draft'],
  ['personal', 'Personal'],
  ['reference', 'Reference'],
  ['literature', 'Reading'],
];

const KIND_HINT: Record<string, string> = {
  fleeting: 'Capture an idea as it comes to you.',
  permanent: 'Write one idea in your own words and link it to another note with [[Title]].',
  draft: 'A work in progress, such as a paper outline, pitch or chapter.',
  personal: 'A personal list, recipe or thought.',
  reference: 'A method, tool or guide.',
  literature: 'A paper, book or talk and what you took from it.',
};

function NewNote({ init, onDone }: { init: NewNoteInit; onDone: () => void }) {
  const [kind, setKind] = useState(init.kind ?? 'fleeting');
  const [title, setTitle] = useState(init.title ?? '');
  const [text, setText] = useState(init.text ?? '');
  const from = init.from;
  const [busy, setBusy] = useState(false);
  // growing an idea: the new note needs its own title
  const ok = from ? !!title.trim() : !!(title.trim() || text.trim());

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    const path = await createNote(kind, title, text.replace(/^\s+/, ''));
    setBusy(false);
    if (path) {
      onDone();
      location.hash = noteHref(path);
    }
  };

  return (
    <form class="card new-note" onSubmit={submit}>
      <div class="seg seg-small" role="radiogroup" aria-label="Note type">
        {NEW_KINDS.map(([k, label]) => (
          <button type="button" role="radio" class="seg-btn" key={k} aria-checked={kind === k} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {label}
          </button>
        ))}
      </div>
      <p class={`kind-hint${kind === 'permanent' ? ' is-permanent' : ''}`}>{from && kind === 'permanent' ? `From the idea “${from.title}”. Write one idea per note in your own words.` : KIND_HINT[kind]}</p>
      <label class="sr-only" for="new-note-title">
        Title
      </label>
      <input
        id="new-note-title"
        class="input new-note-title"
        placeholder={kind === 'fleeting' ? 'Title (defaults to the first line)' : 'Title'}
        value={title}
        autoFocus
        onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
      />
      <AutoTextarea id="new-note-text" label="Note text" value={text} onInput={setText} rows={4} placeholder={kind === 'permanent' ? 'Your idea in a few sentences…' : 'Write…'} />
      {from && (
        <div class="grow-ref">
          <p class="grow-ref-head">Original idea for reference (not copied)</p>
          <blockquote class="grow-ref-text">{from.text || from.title}</blockquote>
        </div>
      )}
      <div class="form-actions">
        <button class="btn btn-accent" disabled={!ok || busy}>
          {kind === 'fleeting' ? 'Keep idea' : 'Create note'}
        </button>
        <button type="button" class="btn btn-quiet" onClick={onDone}>
          Cancel
        </button>
        <span class="muted small form-tip">Ctrl+Enter to save</span>
      </div>
    </form>
  );
}
