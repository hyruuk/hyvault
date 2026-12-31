// One search for the whole vault: notes, tasks, projects, journal and the rest.

import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Empty, Icon } from '../components/ui';
import { fileHref, fileTitle } from '../lib/data';
import { noteWhen } from '../lib/format';
import { KIND_ONE, kindOf } from '../lib/links';
import { dateOf, searchVault, TYPES, typeOf, type FileKind } from '../lib/everything';
import type { Hit } from '../lib/search';
import { clock, useStore } from '../store';

const ONE: Record<string, string> = { task: 'Task', project: 'Project', journal: 'Journal', brief: 'Brief', handoff: 'Message', watch: 'Watch', capture: 'Capture' };
const FIRST = 40;
const RECENT = 12;

const params = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

export function Search() {
  const items = useStore().snap!.items;
  const today = clock().date;
  const [q, setQ] = useState(() => params().get('q') ?? '');
  const [type, setType] = useState<FileKind | ''>(() => (Object.hasOwn(TYPES, params().get('in') ?? '') ? params().get('in') as FileKind : ''));
  const [all, setAll] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => input.current?.focus(), []);
  // a search sent by the phone's widget to a page already open
  useEffect(() => {
    const read = () => setQ(params().get('q') ?? '');
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  // the address holds the search, so that Back brings it back
  useEffect(() => {
    const next = new URLSearchParams({ ...(q.trim() ? { q } : {}), ...(type ? { in: type } : {}) }).toString();
    history.replaceState(null, '', `#/search${next ? `?${next}` : ''}`);
    setAll(false);
  }, [q, type]);

  const hits = useMemo(() => (q.trim() ? searchVault(items, q, type) : null), [items, q, type]);
  const recent = useMemo(() => items
    .filter((it) => (type ? typeOf(it) === type : typeOf(it) !== 'other') && !it.path.startsWith('archive/'))
    .sort((a, b) => dateOf(b).localeCompare(dateOf(a))).slice(0, RECENT), [items, type]);
  const shown = hits && !all ? hits.slice(0, FIRST) : hits;
  const exact = hits?.filter((h) => !h.close).length ?? 0;
  const firstClose = shown?.find((h) => h.close);

  return (
    <>
      <h1 class="sr-only">Search</h1>
      <div class="notes-tools">
        <label class="search search-big">
          <span class="sr-only">Search the vault</span>
          <Icon name="search" size={18} />
          <input ref={input} class="input search-input" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search everything…" value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQ('');
              if (e.key === 'Enter' && hits?.length) location.hash = fileHref(hits[0].item);
            }} />
        </label>
        <div class="filters">
          <div class="seg" role="group" aria-label="Where to search">
            <button type="button" class="seg-btn" aria-pressed={!type} onClick={() => setType('')}>All</button>
            {(Object.keys(TYPES) as FileKind[]).map((t) => (
              <button type="button" key={t} class="seg-btn" aria-pressed={type === t} onClick={() => setType(type === t ? '' : t)}>{TYPES[t]}</button>
            ))}
          </div>
        </div>
      </div>
      <div role="status" class="results-note">{!hits ? 'Recent' : !exact && hits.length ? 'No exact match' : exact === 1 ? '1 result' : `${exact} results`}</div>
      {hits && !hits.length && <Empty>Nothing for “{q.trim()}”.</Empty>}
      <ul class="note-rows">
        {(shown ?? recent.map((item): Hit => ({ item, title: fileTitle(item), score: 0 }))).map((h) => <Fragment key={h.item.path}>
          {h === firstClose && <li class="results-note">Close matches</li>}
          <li class="note-row">
            <a class="note-row-link" href={fileHref(h.item)}>
              <span class="note-row-title">{h.title}</span>
              {h.snippet && <Snippet {...h.snippet} />}
            </a>
            <span class="note-row-meta">
              <span>{h.item.type === 'note' ? KIND_ONE[kindOf(h.item)] ?? 'Note' : ONE[h.item.type] ?? h.item.type}</span>
              {dateOf(h.item) && <span>{noteWhen(dateOf(h.item), today)}</span>}
            </span>
          </li>
        </Fragment>)}
      </ul>
      {hits && shown!.length < hits.length && <button type="button" class="link-btn" onClick={() => setAll(true)}>Show all</button>}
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
