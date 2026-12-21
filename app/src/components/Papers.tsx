// Paper suggestions of a theme (knowledge/papers.json), each with
// “Créer une note de lecture” → notes/literature/<Auteur Année Titre>.md,
// already linked (## Liens) to the closest notes of the theme and tagged from
// its keywords; “Déjà lu” and “Pas pour moi” put the paper aside for good
// (knowledge/refused.json `papers`).

import { useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { createLiteratureNote, dismissPaper } from '../lib/actions';
import { noteIndex } from '../lib/data';
import { authorsShort, doiUrl, existingLiterature, literatureLinks, themeTags, type Paper, type Theme } from '../lib/knowledge';
import { linkKey, noteHref } from '../lib/links';
import { getState } from '../store';

export function Papers({ papers, notes, theme }: { papers: Paper[]; notes: Item[]; theme?: Theme }) {
  return (
    <ul class="papers">
      {papers.map((p) => (
        <PaperRow key={p.doi ?? p.openalex_id ?? p.title} p={p} notes={notes} theme={theme} />
      ))}
    </ul>
  );
}

function PaperRow({ p, notes, theme }: { p: Paper; notes: Item[]; theme?: Theme }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const existing = existingLiterature(notes, p);
  const href = p.url ?? (p.doi ? doiUrl(p.doi) : undefined);
  const meta = [authorsShort(p.authors), p.venue, p.year ? String(p.year) : '', p.cited_by ? `cited ${p.cited_by.toLocaleString('en-US')} times` : ''].filter(Boolean);
  const index = noteIndex(getState().snap!.items);
  const why = p.why ? index.byKey.get(linkKey(p.why)) : undefined;
  const canDismiss = !existing && !!(p.doi || p.openalex_id);

  const create = async () => {
    setBusy(true);
    const path = await createLiteratureNote(p, notes, { links: literatureLinks(p, theme, index), tags: themeTags(theme) });
    setBusy(false);
    if (path) location.hash = noteHref(path);
  };

  return (
    <li class="paper">
      <p class="paper-title">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {p.title}
          </a>
        ) : (
          p.title
        )}
      </p>
      <p class="paper-meta">{meta.join(' · ')}</p>
      {p.why && (
        <p class="paper-why">
          based on your note {why ? <a href={noteHref(why.path)}>{p.why}</a> : <span>{p.why}</span>}
        </p>
      )}
      {open && p.abstract && <p class="paper-abstract">{p.abstract}</p>}
      <div class="paper-actions">
        {existing ? (
          <a class="btn btn-sm" href={noteHref(existing.path)}>
            Your reading note
          </a>
        ) : (
          <button type="button" class="btn btn-sm" onClick={create} disabled={busy}>
            Create reading note
          </button>
        )}
        {p.abstract && (
          <button type="button" class="btn btn-quiet btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide abstract' : 'Abstract'}
          </button>
        )}
        {canDismiss && (
          <>
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => dismissPaper(p, 'read')} title="Hide suggestion">
              Already read
            </button>
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => dismissPaper(p, 'not-for-me')} title="Hide suggestion">
              Not for me
            </button>
          </>
        )}
      </div>
    </li>
  );
}
