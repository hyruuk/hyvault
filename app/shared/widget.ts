import { slugOf, todayTasks } from './tasks';
import type { Item } from './types';

export interface WidgetSettings {
  theme: 'midnight' | 'paper' | 'forest';
  layout: 'compact' | 'comfortable';
  showHeader: boolean;
  limit: 1 | 2 | 3;
  pinned: string[];
  hidden: string[];
}

export const defaultWidgetSettings: WidgetSettings = {
  theme: 'midnight', layout: 'comfortable', showHeader: true, limit: 3, pinned: [], hidden: [],
};

function validSlugs(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 500 && new Set(value).size === value.length &&
    value.every(s => typeof s === 'string' && s.length > 0 && s.length <= 255 && !/^[.]|[\\/\x00-\x1f]/.test(s));
}

export function parseWidgetSettings(input: unknown): WidgetSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !Object.hasOwn(defaultWidgetSettings, key))) throw new Error('Invalid widget settings');
  const { theme, layout, showHeader, limit, pinned, hidden } = input as Partial<WidgetSettings>;
  if ((theme !== 'midnight' && theme !== 'paper' && theme !== 'forest') ||
      (layout !== 'compact' && layout !== 'comfortable') || typeof showHeader !== 'boolean' ||
      (limit !== 1 && limit !== 2 && limit !== 3) || !validSlugs(pinned) || !validSlugs(hidden) ||
      pinned.some(slug => hidden.includes(slug))) throw new Error('Invalid widget settings');
  return { theme, layout, showHeader, limit, pinned: [...pinned], hidden: [...hidden] };
}

export function widgetCandidates(items: Item[]) {
  return todayTasks(items.filter(({ path, fm, error }) =>
    !error && /^tasks\/[^/.][^/]*\.md$/.test(path) && typeof fm.title === 'string' && fm.title.trim() &&
    !fm.private && !fm.confidential && (fm.tags == null || (Array.isArray(fm.tags) &&
      !fm.tags.some(tag => typeof tag !== 'string' || /^(private|confidential|privé|confidentiel|no-widget)$/i.test(tag.trim()))))));
}

export function selectWidgetTitles(items: Item[], settings: WidgetSettings): string[] {
  const hidden = new Set(settings.hidden);
  const order = new Map(settings.pinned.map((slug, index) => [slug, index]));
  const rank = (item: Item) => order.get(slugOf(item.path)) ?? order.size;
  return widgetCandidates(items)
    .filter(item => !hidden.has(slugOf(item.path)))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, settings.limit)
    .map(({ fm }) => String(fm.title).replace(/\s+/g, ' ').trim().slice(0, 100));
}
