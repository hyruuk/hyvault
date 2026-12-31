import { useEffect, useState } from 'preact/hooks';
import { selectionRevision } from '../../shared/points';
import { stickyLines } from '../../shared/sticky';
import type { Item } from '../../shared/types';
import { api } from '../api';
import { fileHref } from '../lib/data';
import { useStore } from '../store';

/** `#/today/sticky?point=2&r=…` → { point, token }, or undefined for any other address. */
export function stickyPoint(hash: string): { point: number; token: string } | undefined {
  const [route, query] = hash.split('?');
  if (route !== '#/today/sticky') return undefined;
  const params = new URLSearchParams(query);
  const raw = params.getAll('point');
  return { point: raw.length === 1 && /^\d{1,2}$/.test(raw[0]) ? Number(raw[0]) : -1, token: params.get('r') ?? '' };
}

/**
 * A line tapped on the phone. The feed only numbers the lines, so the same
 * selection is made here, for the same revision and day, to find its file.
 * A line without a file simply stays on Today.
 */
export function StickyLink({ items, today }: { items: Item[]; today: string }) {
  const link = stickyPoint(location.hash);
  const head = useStore().snap!.sha;
  const [message, say] = useState('');
  useEffect(() => {
    say('');
    if (!link || link.point < 0) return;
    let live = true;
    (async () => {
      if (await selectionRevision(head, today) !== link.token) {
        if (live) say('The vault has changed since your last widget sync. Refresh the widget to open its lines from here.');
        return;
      }
      const { settings } = await api.widgetSettings();
      const item = stickyLines(items, settings, today)[link.point]?.item;
      if (live && item) location.replace(fileHref(item));
    })().catch(() => { if (live) say('Could not match the widget line.'); });
    return () => { live = false; };
  }, [head, today, link?.point, link?.token]);
  return message ? <p class="muted" role="status">{message}</p> : null;
}
