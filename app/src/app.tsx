import { useEffect, useRef, useState } from 'preact/hooks';
import { LostDrafts, Workspace, OpenFiles } from './components/Workspace';
import { File } from './views/File';
import { QuickCapture } from './components/QuickCapture';
import { Settings } from './components/Settings';
import { Icon, Toasts } from './components/ui';
import { byType, openForOwner } from './lib/data';
import { refresh, useStore } from './store';
import { Inbox } from './views/Inbox';
import { Memory } from './views/Memory';
import { Graph } from './views/Graph';
import { Notes } from './views/Notes';
import { Projects } from './views/Projects';
import { Tasks } from './views/Tasks';
import { Search } from './views/Search';
import { ThemePage } from './views/Theme';
import { Day } from './views/Day';
import { Today } from './views/Today';
import { Assistant } from './views/Assistant';

export const ROUTES = [
  { id: 'today', label: 'Today', key: '1' },
  { id: 'assistant', label: 'Assistant', key: '2' },
  { id: 'tasks', label: 'Tasks', key: '3' },
  { id: 'projects', label: 'Projects', key: '4' },
  { id: 'inbox', label: 'Inbox', key: '5' },
  { id: 'notes', label: 'Notes', key: '6' },
  { id: 'graph', label: 'Graph', key: '7' },
  { id: 'memory', label: 'Memory', key: '8' },
  { id: 'search', label: 'Search', key: '/' },
  // pages reached from another one: always with a day, a theme or a file
  { id: 'days', label: 'Day', key: '' },
  { id: 'themes', label: 'Theme', key: '' },
  { id: 'files', label: 'File', key: '' },
] as const;
type RouteId = (typeof ROUTES)[number]['id'];

const GROUPS: { label: string; icon: 'home' | 'tasks' | 'notes'; views: RouteId[] }[] = [
  { label: 'Home', icon: 'home', views: ['today', 'assistant'] },
  { label: 'Tasks', icon: 'tasks', views: ['tasks', 'projects', 'inbox'] },
  { label: 'Notes', icon: 'notes', views: ['notes', 'graph', 'memory'] },
];
const PARENT: Partial<Record<RouteId, RouteId>> = { themes: 'notes', days: 'tasks' };
type Marks = Partial<Record<RouteId, boolean>>;

/** The three sections, at the top on a wide screen and at the bottom on a phone. */
function SectionLinks({ route, marks, icons }: { route: RouteId; marks: Marks; icons?: boolean }) {
  const at = PARENT[route] ?? route;
  return (
    <>
      {GROUPS.map((g) => (
        <a key={g.label} href={`#/${g.views[0]}`}
          onClick={() => { if (g.views[0] === route) window.scrollTo(0, 0); }}
          aria-current={g.views.includes(at) ? 'page' : undefined}>
          {icons && <Icon name={g.icon} size={21} />}
          {g.label}
          {g.views.some((id) => marks[id]) && <span class="nav-mark" aria-label="New activity" />}
        </a>
      ))}
    </>
  );
}

function SubLinks({ route: page, marks }: { route: RouteId; marks: Marks }) {
  const route = PARENT[page] ?? page;
  const group = GROUPS.find((g) => g.views.includes(route));
  const start = useRef<[number, number] | null>(null);
  const wheel = useRef({ time: 0, delta: 0, moved: false });
  if (!group) return null;
  const step = (sign: number) => {
    const next = group.views[group.views.indexOf(route) + sign];
    if (next) location.hash = `#/${next}`;
  };
  return (
        <div class="sub-links" aria-label={group.label}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            start.current = e.touches.length === 1 ? [touch.clientX, touch.clientY] : null;
          }}
          onTouchEnd={(e) => {
            if (!start.current) return;
            const [x, y] = start.current;
            start.current = null;
            const end = e.changedTouches[0];
            const dx = x - end.clientX;
            if (Math.abs(dx) > Math.max(35, Math.abs(y - end.clientY) * 1.5)) {
              e.preventDefault();
              step(Math.sign(dx));
            }
          }}
          onWheel={(e) => {
            if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || e.ctrlKey) return;
            e.preventDefault();
            const w = wheel.current;
            if (e.timeStamp - w.time > 200) {
              w.delta = 0;
              w.moved = false;
            }
            w.time = e.timeStamp;
            w.delta += e.deltaX;
            if (!w.moved && Math.abs(w.delta) > 36) {
              step(Math.sign(w.delta));
              w.moved = true;
            }
          }}>
          {group.views.map((id) => (
            <a href={`#/${id}`} key={id} aria-current={route === id ? 'page' : undefined}>
              {ROUTES.find((r) => r.id === id)!.label}
              {marks[id] && <span class="nav-mark" />}
            </a>
          ))}
        </div>
  );
}

/** Views that moved: an old link or bookmark still opens the right page. */
const OLD_ROUTES: Record<string, RouteId> = { messages: 'assistant', watches: 'assistant', widget: 'today' };
/** Lists that are now part of another page; one day, one theme or one file keeps its own. */
const OLD_LISTS: Partial<Record<RouteId, RouteId>> = { themes: 'notes', files: 'search', days: 'tasks' };

/** `#/notes/<path>` → {id: 'notes', sub: '<path>'} (sub still URI-encoded). */
function currentRoute(): { id: RouteId; sub: string } {
  const h = location.hash.replace(/^#\/?/, '');
  const first = h.split(/[/?]/)[0];
  const id = OLD_ROUTES[first] ?? first;
  const known = ROUTES.find((r) => r.id === id)?.id as RouteId | undefined;
  const sub = known && h[id.length] === '/' ? h.slice(id.length + 1).split('#')[0] : '';
  return { id: (known && !sub && OLD_LISTS[known]) || known || 'today', sub };
}

function useRoute(): { id: RouteId; sub: string } {
  const [route, setRoute] = useState(currentRoute);
  useEffect(() => {
    let last = currentRoute();
    const on = () => {
      const next = currentRoute();
      setRoute(next);
      // a task's sheet opens over the list: keep the list where it was
      if (!(next.id === 'tasks' && last.id === 'tasks')) window.scrollTo(0, 0);
      last = next;
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function App() {
  const s = useStore();
  const login = s.needsLogin && <a class="btn" href="/" target="_blank" rel="noopener noreferrer">Sign in</a>;
  const { id: route, sub } = useRoute();
  const [capturing, setCapturing] = useState(false);
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    refresh(false);
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last > 10_000) {
        last = Date.now();
        refresh(true);
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && onFocus();
    addEventListener('focus', onFocus);
    const onLine = () => void refresh(true);
    addEventListener('online', onLine);
    document.addEventListener('visibilitychange', onVisible);
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const r = ROUTES.find((x) => x.key === e.key);
      if (document.querySelector('dialog[open]')) return;
      if (r) {
        e.preventDefault();
        if (r.id === 'search' && currentRoute().id === 'search') document.querySelector<HTMLInputElement>('.search-big input')?.focus();
        else location.hash = `#/${r.id}`;
      }
      else if (e.key === 'r') refresh(true);
      else if (e.key === 'e') {
        const button = document.querySelector<HTMLButtonElement>('main .note-edit-btn');
        if (button) { e.preventDefault(); button.click(); }
      }
      else if (e.key === 'c') {
        e.preventDefault();
        setCapturing(true);
      }
    };
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('focus', onFocus);
      removeEventListener('online', onLine);
      document.removeEventListener('visibilitychange', onVisible);
      removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    const r = ROUTES.find((x) => x.id === route)!;
    // a note, a task, a theme or a file puts its own title
    if (!sub || route === 'today' || route === 'days' || route === 'graph' || route === 'memory') document.title = `${r.label} · hyvault`;
  }, [route, sub]);

  const items = s.snap?.items ?? [];
  useEffect(() => {
    const hash = location.hash.split('#')[2];
    if (!hash || !sub || !s.snap) return;
    const normalize = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    let target;
    try { target = normalize(decodeURIComponent(hash)); } catch { return; }
    const frame = requestAnimationFrame(() => {
      const headings = document.querySelectorAll('main .prose :is(h1,h2,h3,h4,h5,h6)');
      [...headings].find((h) => normalize(h.textContent ?? '') === target)?.scrollIntoView();
    });
    return () => cancelAnimationFrame(frame);
  }, [location.hash, !!s.snap]);
  const marks: Partial<Record<RouteId, boolean>> = {
    inbox: byType(items, 'capture').length > 0,
    assistant: openForOwner(items).length > 0,
  };

  return (
    <Workspace items={items} href={`#/${route}/${sub}`}>
      <a class="skip" href="#main">
        Skip to content
      </a>
      <nav class="nav" aria-label="Sections">
        <div class="primary-links"><SectionLinks route={route} marks={marks} /></div>
        <SubLinks route={route} marks={marks} />
        <div class="nav-tools">
          <OpenFiles />
          <button type="button" class="btn btn-quiet btn-icon sync" onClick={() => refresh(true)} aria-label="Refresh (r)" title="Refresh (r)" disabled={s.loading}>
            <span class={s.loading || s.pending ? 'spin' : ''}>
              <Icon name="refresh" size={16} />
            </span>
            <span class="sync-label">{s.pending ? 'Saving…' : s.loading ? 'Refreshing…' : s.offline && globalThis.hyvault ? 'Offline' : s.error ? 'Retry' : s.snap?.waiting ? 'Not sent yet' : 'Up to date'}</span>
          </button>
          <button type="button" class="btn btn-quiet btn-icon" onClick={() => setSettings(true)} aria-label="Settings" title="Settings">
            <Icon name="settings" size={18} />
          </button>
          <a class="btn btn-quiet btn-icon wide-only" href="#/search" aria-label="Search (/)" title="Search (/)" aria-current={route === 'search' ? 'page' : undefined}>
            <Icon name="search" size={18} />
          </a>
          <button type="button" class="btn btn-quiet capture-btn wide-only" onClick={() => setCapturing(true)} title="Capture something (c)" aria-keyshortcuts="c">
            <Icon name="plus" size={15} />
            <span>Capture</span>
          </button>
          {s.snap && s.snap.ref !== 'main' && <span class="ref-note">branch {s.snap.ref}</span>}
        </div>
      </nav>
      <main id="main" tabIndex={-1}>
        <div class={`page${route === 'today' ? ' day' : ''}${route === 'graph' || route === 'memory' || (route === 'notes' && sub) ? ' page-wide' : ''}`}>
          {!s.snap && s.error ? (
            <div class="notice">
              <h1>No data</h1>
              <p>{s.error}</p>
              {login}
              <button class="btn" onClick={() => refresh(true)}>
                Retry
              </button>
            </div>
          ) : !s.snap ? (
            <div class="loading" aria-busy="true">
              <span class="loading-dot" />
              <span>Loading…</span>
            </div>
          ) : (
            <>
              {s.offline && globalThis.hyvault ? <p class="notice notice-soft">Offline. What you change is kept here and sent with the next connection.</p>
                : s.error && <p class="notice notice-soft">Could not refresh. {s.error} {login}</p>}
              {!s.error && s.snap.stuck && <p class="notice notice-soft">A change made on this phone could not be sent yet. {s.snap.stuck}</p>}
              <LostDrafts />
              {route === 'today' && <Today />}
              {route === 'inbox' && <Inbox />}
              {route === 'tasks' && <Tasks sub={sub} />}
              {route === 'projects' && <Projects />}
              {route === 'assistant' && <Assistant />}
              {route === 'memory' && <Memory items={items} sub={sub} />}
              {route === 'search' && <Search />}
              {route === 'files' && <File sub={sub} items={items} />}
              {route === 'notes' && <Notes sub={sub} />}
              {route === 'graph' && <Graph sub={sub} />}
              {route === 'days' && <Day sub={sub} />}
              {route === 'themes' && <ThemePage sub={sub} />}
            </>
          )}
        </div>
      </main>
      <nav class="tabbar" aria-label="Sections">
        <SectionLinks route={route} marks={marks} icons />
        <a href="#/search" aria-current={route === 'search' ? 'page' : undefined}><Icon name="search" size={21} />Search</a>
        <button type="button" onClick={() => setCapturing(true)}><Icon name="plus" size={21} />Capture</button>
      </nav>
      {settings && <Settings onClose={() => setSettings(false)} />}
      {capturing && s.snap && <QuickCapture onClose={() => setCapturing(false)} onFail={() => setCapturing(true)} />}
      <Toasts toasts={s.toasts} />
    </Workspace>
  );
}
