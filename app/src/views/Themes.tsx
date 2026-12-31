import { AGENT_NAME } from '../roles';
// Themes: clusters of notes by meaning (knowledge/themes.json), their
// keywords and notes, and paper suggestions (knowledge/papers.json).

import { useEffect } from 'preact/hooks';
import { Papers } from '../components/Papers';
import { Disclosure, Empty, PageHeader, ThemeDot, useDark } from '../components/ui';
import { themeColor } from '../lib/color';
import { noteIndex } from '../lib/data';
import { when } from '../lib/format';
import { centralNotes, readKnowledge, visiblePapers, type Paper, type Theme } from '../lib/knowledge';
import { KIND_ONE, kindOf, noteHref, noteTitleOf } from '../lib/links';
import { clock, useStore } from '../store';
import type { Item } from '../../shared/types';

export function Themes({ sub }: { sub: string }) {
  const s = useStore();
  const k = readKnowledge(s.snap!.knowledge);
  const index = noteIndex(s.snap!.items);
  const dark = useDark();
  const today = clock().date;
  const literature = index.notes.filter((n) => kindOf(n) === 'literature');

  useEffect(() => {
    if (!sub) return;
    const el = document.getElementById(`theme-${decodeURIComponent(sub)}`);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
  }, [sub]);

  if (!k.themes) {
    return (
      <>
        <PageHeader title="Themes" />
        <div class="calm-empty">
          <p>The first analysis has not run yet.</p>
          <p class="muted">
            Each night, <code>vault knowledge</code> groups related notes and suggests reading. Themes will appear here.
          </p>
        </div>
      </>
    );
  }

  const themes = [...k.themes].map((t, i) => ({ t, color: themeColor(i, dark) }));
  const generated = k.generated ? when(k.generated.slice(0, 16), today) : '';

  return (
    <>
      <PageHeader
        title="Themes"
        lead={
          <>
            {themes.some(({ t }) => t.tag) ? 'Your themes, one per tag, with suggested reading.' : `Notes grouped by meaning, with suggested reading. ${AGENT_NAME} names each theme during the weekly review.`}
            {generated && <span class="lead-note"> Updated {generated}.</span>}
          </>
        }
      />
      <nav class="theme-index" aria-label="Themes">
        {themes.map(({ t, color }) => (
          <a key={t.id} href={`#/themes/${encodeURIComponent(t.id)}`} class="theme-chip">
            <ThemeDot color={color} />
            {t.label}
          </a>
        ))}
      </nav>
      {themes.length === 0 && <Empty>No themes yet.</Empty>}
      <div class="theme-list">
        {themes.map(({ t, color }) => (
          <ThemeCard
            key={t.id}
            t={t}
            color={color}
            notes={centralNotes(t, index)}
            papers={k.papers?.has(t.id) ? visiblePapers(k, k.papers.get(t.id)!) : undefined}
            query={k.paperQueries.get(t.id)}
            literature={literature}
          />
        ))}
      </div>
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
        <h2 id={`th-${t.id}`}>
          <ThemeDot color={color} />
          {t.label}
          {t.named === false && <span class="pill">working title</span>}
        </h2>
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
