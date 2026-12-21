// "Notes liées": notes close in meaning (knowledge/related.json), or, for a
// note the nightly job has not seen yet, “Proches (calcul rapide)” from
// shared tags and words, computed here. Each says what the notes share.
// “Lier” adds [[Target]] under "## Liens" of this note; “Pas lié” records
// the pair in knowledge/refused.json, so neither list proposes it again.

import { useMemo, useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { linkNotes, refuseLink } from '../lib/actions';
import { noteIndex } from '../lib/data';
import { quickRelated, readKnowledge, sharedWith, suggestionsFor } from '../lib/knowledge';
import { noteHref, noteTitleOf } from '../lib/links';
import { useStore } from '../store';

interface Row {
  path: string;
  item: Item;
  shared: string[];
  linksBack: boolean;
}

export function Related({ note }: { note: Item }) {
  const s = useStore();
  const k = useMemo(() => readKnowledge(s.snap!.knowledge), [s.snap!.knowledge]);
  const index = noteIndex(s.snap!.items);
  const [linked, setLinked] = useState<string[]>([]);

  // the job's list when it knows the note; the quick one otherwise
  const computed = !!k.related?.has(note.path);
  const rows: Row[] = useMemo(
    () => (computed ? suggestionsFor(k, index, note.path).map((r) => ({ ...r, shared: sharedWith(index, note.path, r.path) })) : quickRelated(k, index, note.path)),
    [computed, k, index, note.path],
  );
  const justLinked = linked.map((p) => index.byPath.get(p)).filter((x): x is Item => !!x);

  return (
    <section class="aside-block">
      <h2 class="aside-title">{computed ? 'Related notes' : 'Similar notes (quick match)'}</h2>
      {!computed && rows.length > 0 && <p class="aside-hint">Based on shared words and tags until the nightly update.</p>}
      {rows.length === 0 && justLinked.length === 0 && <p class="aside-empty">{computed ? 'No more suggestions for this note.' : 'No similar notes yet.'}</p>}
      <ul class="related">
        {rows.map((r) => (
          <li key={r.path} class="related-item">
            <a class="related-title" href={noteHref(r.path)}>
              {noteTitleOf(r.item)}
            </a>
            <span class="related-why">{r.shared.length ? `shared ${r.shared.join(', ')}` : 'similar meaning'}</span>
            <span class="related-actions">
              <button
                type="button"
                class="btn btn-sm related-yes"
                onClick={async () => {
                  setLinked((l) => [...l, r.path]);
                  await linkNotes(note, r.item);
                }}
                aria-label={`Link “${noteTitleOf(r.item)}” to this note`}
              >
                Link
              </button>
              <button type="button" class="btn btn-quiet btn-sm" onClick={() => refuseLink(note, r.item)} aria-label={`“${noteTitleOf(r.item)}” is unrelated`}>
                Unrelated
              </button>
            </span>
            {r.linksBack && <span class="related-note">already links here</span>}
          </li>
        ))}
      </ul>
      {justLinked.length > 0 && <p class="related-done">Added to links {justLinked.map((n, i) => [i > 0 && ', ', <a href={noteHref(n.path)}>{noteTitleOf(n)}</a>])}</p>}
    </section>
  );
}
