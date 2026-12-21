import { slugOf, todayTasks } from './tasks';
import type { Item } from './types';

export const views = {tasks:'Today', zen:'Zen horizon', graph:'Nodes graph', week:'Last 7 days'};
export interface WidgetSettings {
  view?: keyof typeof views;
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
      Object.keys(input).some(key => key !== 'view' && !Object.hasOwn(defaultWidgetSettings, key))) throw new Error('Invalid widget settings');
  const { view, theme, layout, showHeader, limit, pinned, hidden } = input as Partial<WidgetSettings>;
  if (view !== undefined && (typeof view !== 'string' || !Object.hasOwn(views,view))) throw new Error('Invalid view');
  if ((theme !== 'midnight' && theme !== 'paper' && theme !== 'forest') ||
      (layout !== 'compact' && layout !== 'comfortable') || typeof showHeader !== 'boolean' ||
      (limit !== 1 && limit !== 2 && limit !== 3) || !validSlugs(pinned) || !validSlugs(hidden) ||
      pinned.some(slug => hidden.includes(slug))) throw new Error('Invalid widget settings');
  return { ...(view ? {view} : {}), theme, layout, showHeader, limit, pinned: [...pinned], hidden: [...hidden] };
}

export function visibleOnWidget({fm,error}: Item) {
  return !error && !fm.private && !fm.confidential && (fm.tags == null || (Array.isArray(fm.tags) &&
      !fm.tags.some(tag => typeof tag !== 'string' || /^(private|confidential|privé|confidentiel|no-widget)$/i.test(tag.trim()))));
}

export function widgetCandidates(items: Item[]) {
  return todayTasks(items.filter(item => visibleOnWidget(item) &&
    /^tasks\/[^/.][^/]*\.md$/.test(item.path) && typeof item.fm.title === 'string' && item.fm.title.trim()));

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
