// One theme (knowledge/themes.json): its keywords and notes, and suggested
// papers (knowledge/papers.json). The list of themes is the Notes page.

import { useEffect } from 'preact/hooks';
import { Papers } from '../components/Papers';
import { Disclosure, Empty, ThemeDot, useDark } from '../components/ui';
import { themeColor } from '../lib/color';
import { noteIndex } from '../lib/data';
import { when } from '../lib/format';
import { centralNotes, readKnowledge, visiblePapers, type Paper, type Theme } from '../lib/knowledge';
import { KIND_ONE, kindOf, noteHref, noteTitleOf } from '../lib/links';
import { clock, useStore } from '../store';
import type { Item } from '../../shared/types';

export function ThemePage({ sub }: { sub: string }) {
  const s = useStore();
  const k = readKnowledge(s.snap!.knowledge);
  const index = noteIndex(s.snap!.items);
  const dark = useDark();
  const today = clock().date;
  const themes = (k.themes ?? []).map((t, i) => ({ t, color: themeColor(i, dark) }));
  const id = decodeURIComponent(sub);
  const one = themes.find(({ t }) => t.id === id);
  useEffect(() => {
    if (one) document.title = `${one.t.label} · hyvault`;
  }, [one?.t.label]);
  return (
    <>
      <a class="back" href="#/notes">← Notes</a>
      {themes.length > 1 && (
        <nav class="theme-index" aria-label="Themes">
          {themes.map(({ t, color }) => (
            <a key={t.id} href={`#/themes/${encodeURIComponent(t.id)}`} class="theme-chip" aria-current={t.id === id ? 'page' : undefined}>
              <ThemeDot color={color} />
              {t.label}
            </a>
          ))}
        </nav>
      )}
      {one ? (
        <ThemeCard
          t={one.t}
          color={one.color}
          notes={centralNotes(one.t, index)}
          papers={k.papers?.has(one.t.id) ? visiblePapers(k, k.papers.get(one.t.id)!) : undefined}
          query={k.paperQueries.get(one.t.id)}
          literature={index.notes.filter((n) => kindOf(n) === 'literature')}
        />
      ) : <Empty>This theme is gone. It may have been renamed.</Empty>}
      {k.generated && <p class="muted small">Updated {when(k.generated.slice(0, 16), today)}.</p>}
    </>
  );
}

function ThemeCard({ t, color, notes, papers, query, literature }: { t: Theme; color: string; notes: Item[]; papers?: Paper[]; query?: string; literature: Item[] }) {
  const shown = notes.slice(0, 8);
  const rest = notes.slice(8);
  const list = (ns: Item[]) => (
    <ul class="theme-notes">
      {ns.map((n) => (
        <li key={n.path}>
          <a href={noteHref(n.path)}>{noteTitleOf(n)}</a>
          <span class="theme-note-kind">{KIND_ONE[kindOf(n)] ?? ''}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section class="card theme-card" id={`theme-${t.id}`} aria-labelledby={`th-${t.id}`} style={{ '--theme': color }}>
      <header class="theme-head">
        <h1 id={`th-${t.id}`}>
          <ThemeDot color={color} />
          {t.label}
          {t.named === false && <span class="pill">working title</span>}
        </h1>
        <a class="aside-quiet" href={`#/graph/theme:${encodeURIComponent(t.id)}`}>
          View in graph
        </a>
      </header>
      {t.keywords.length > 0 && (
        <p class="theme-keywords" aria-label="Keywords">
          {t.keywords.slice(0, 10).map((w) => (
            <span key={w}>{w}</span>
          ))}
        </p>
      )}
      {shown.length ? list(shown) : <Empty>No notes yet.</Empty>}
      {rest.length > 0 && <Disclosure label={`${rest.length} more notes`}>{list(rest)}</Disclosure>}
      {papers && papers.length > 0 && (
        <div class="theme-papers">
          <h3 class="theme-sub">Reading list{query && <span class="theme-query"> · based on “{query}”</span>}</h3>
          <Papers papers={papers.slice(0, 2)} notes={literature} theme={t} />
          {papers.length > 2 && (
            <Disclosure label={papers.length === 3 ? 'One more paper' : `${papers.length - 2} more papers`}>
              <Papers papers={papers.slice(2)} notes={literature} theme={t} />
            </Disclosure>
          )}
        </div>
      )}
    </section>
  );
}
