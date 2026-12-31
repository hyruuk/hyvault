import { useEffect, useState } from 'preact/hooks';
import { findRef } from '../../shared/refs';
import type { Item } from '../../shared/types';
import { fileHref } from '../lib/data';

/** `#/today/open?id=t…`: a line tapped in app version 0.14 or later (see shared/refs.ts). */
export function openRef(hash: string): string | undefined {
  const [route, query] = hash.split('?');
  return route === '#/today/open' ? new URLSearchParams(query).get('id') ?? '' : undefined;
}

/** A line tapped on the phone. */
export function StickyLink({ items }: { items: Item[] }) {
  const ref = openRef(location.hash);
  const [message, say] = useState('');
  useEffect(() => {
    say(location.hash.startsWith('#/today/sticky') ? 'Update the phone app to open its lines from here.' : '');
    if (ref === undefined) return;
    let live = true;
    void findRef(items, ref).then((item) => {
      if (!live) return;
      if (item) location.replace(fileHref(item));
      else say('This is no longer in your vault. Refresh the widget.');
    });
    return () => { live = false; };
  }, [ref, items]);
  return message ? <p class="muted" role="status">{message}</p> : null;
}
