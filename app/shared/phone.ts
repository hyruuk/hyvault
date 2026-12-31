// What the phone app asks of the feed (functions/lib/feed.ts). Its settings live on the
// phone: here come only those that change the text. Colours, spacing, pictures and their
// rotation are applied by the widget.

import { REF } from './refs';
import type { View, WidgetSettings } from './widget';

export interface PhoneSettings {
  /** 1 to 10 */
  limit: number;
  /** reminders and suggestions under today's tasks */
  notes: boolean;
  /** names in the hints of the pictures */
  names: boolean;
  /** tasks kept off this phone, by reference (refs.ts) */
  hide: string[];
}

/** From the address: undefined when the phone has no settings yet, null when they make no sense. */
export function phoneSettings(query: URLSearchParams): PhoneSettings | null | undefined {
  const limit = query.get('limit');
  if (limit === null) return undefined;
  const flag = (name: string) => ({ '0': false, '1': true })[query.get(name) ?? ''];
  const notes = flag('notes');
  const names = flag('names');
  const hide = (query.get('hide') ?? '').split(',').filter(Boolean);
  if (!/^([1-9]|10)$/.test(limit) || notes === undefined || names === undefined ||
    hide.length > 50 || hide.some((ref) => !REF.test(ref) || !ref.startsWith('t'))) return null;
  return { limit: Number(limit), notes, names, hide };
}

/** What a phone starts with: the settings kept in the vault (.hyvault/widget.json), if there are any. */
export function firstSettings(config: WidgetSettings) {
  const views = (config.rotation?.views ?? []).filter((v): v is Exclude<View, 'tasks'> => v !== 'tasks');
  return {
    theme: config.theme === 'paper' ? 'light' : 'dark',
    compact: config.layout === 'compact',
    heading: config.showHeader,
    limit: config.limit,
    notes: config.sticky === true,
    names: config.showLabels !== false,
    minutes: config.rotation?.minutes ?? 0,
    views,
  };
}
