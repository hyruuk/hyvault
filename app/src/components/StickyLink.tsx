import { useEffect, useState } from 'preact/hooks';
import { addDays } from '../../shared/dates';
import { sources } from '../../shared/reading';
import { findRef, pageRef } from '../../shared/refs';
import type { Item } from '../../shared/types';
import { fileHref } from '../lib/data';
import { readKnowledge } from '../lib/knowledge';
import { replace } from '../nav';
import { clock, getState } from '../store';

/** `#/today/open?id=t…`: a line tapped in app version 0.14 or later (see shared/refs.ts). */
export function openRef(hash: string): string | undefined {
  const [route, query] = hash.split('?');
  return route === '#/today/open' ? new URLSearchParams(query).get('id') ?? '' : undefined;
}

/** `#/today/open?path=…`: a result of the search in app version 0.21 or later. */
const openPath = (hash: string) => (openRef(hash) === undefined ? null : new URLSearchParams(hash.split('?')[1]).get('path'));

/** A mark of a picture that stands for several files opens the page that lists them. */
export async function pageOf(ref: string, themes: string[], today: string): Promise<string | undefined> {
  const pages = [
    ...Object.keys(sources).map((id) => `notes/reading/${id}`),
    ...themes.map((id) => `themes/${encodeURIComponent(id)}`),
    // the widget may be a few days old
    ...Array.from({ length: 130 }, (_, i) => `days/${addDays(today, i - 105)}`),
  ];
  return pages[(await Promise.all(pages.map(pageRef))).indexOf(ref)];
}

/** What was tapped on the phone. */
export function StickyLink({ items }: { items: Item[] }) {
  const ref = openRef(location.hash);
  const [message, say] = useState('');
  useEffect(() => {
    say(location.hash.startsWith('#/today/sticky') ? 'Update the phone app to open its lines from here.' : '');
    if (ref === undefined) return;
    let live = true;
    const path = openPath(location.hash);
    void (path ? Promise.resolve(items.find((i) => i.path === path)) : findRef(items, ref)).then(async (item) => {
      const page = item ? undefined : await pageOf(ref, (readKnowledge(getState().snap?.knowledge).themes ?? []).map((t) => t.id), clock().date);
      if (!live) return;
      if (item) replace(fileHref(item));
      else if (page) replace(`#/${page}`);
      else say('This is no longer in your vault. Refresh the widget.');
    });
    return () => { live = false; };
  }, [ref, items]);
  return message ? <p class="muted" role="status">{message}</p> : null;
}
