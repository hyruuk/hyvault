import { slugOf, todayTasks } from './tasks';
import type { Item } from './types';

export const views = {tasks:'Today', zen:'Zen horizon', graph:'Nodes graph', week:'Week comparison',
  garden:'Zen garden', universe:'Knowledge universe', heatmap:'Activity heatmap', orbits:'Project orbits',
  tide:'Workload tide', idea:'Idea resurfacing', tree:'Knowledge growth'};
export type View = keyof typeof views;
export const explanations: Record<View,string> = {
  tasks:'Your selected tasks for today.',
  zen:'The sun rises with today’s completions. Each hill shows open work for one active project. The phone shows up to twelve projects with the most open tasks.',
  graph:'Up to 26 connected notes from the latest knowledge graph. Larger dots have more links.',
  week:'Pink shows the last seven days of completions. The faint line shows the previous seven on the same scale. Tap a day to compare.',
  garden:'One plant per active project. A bud opens after the first completed task in the last 14 days. More completions grow a taller flower.',
  universe:'Each galaxy is a theme. Stars reflect the number of notes in it.',
  heatmap:'90 days of completions, from top left to bottom right. Today is circled.',
  orbits:'Active projects orbit closer when they have more tasks today or more recent completions.',
  tide:'The next 14 days, starting today. Waves rise with scheduled tasks, deadlines and follow-ups.',
  idea:'A daily note to revisit, favouring older notes related to today’s tasks. Tap the picture to read it.',
  tree:'Each branch is a type of reading or event. Explore its notes or add a new source.',
};
export interface Rotation { minutes: number; views: View[] }
export function activeView(settings: WidgetSettings, now: number): View {
  const r = settings.rotation;
  return r ? r.views[Math.floor(now / (60000*r.minutes)) % r.views.length] : settings.view ?? 'tasks';
}
export interface WidgetSettings {
  view?: View;
  rotation?: Rotation;
  theme: 'midnight' | 'paper' | 'forest';
  layout: 'compact' | 'comfortable';
  showHeader: boolean;
  showLabels?: boolean;
  /** reminders under today's tasks (shared/sticky.ts); absent in older files = off */
  sticky?: boolean;
  limit: number;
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
      Object.keys(input).some(key => key !== 'view' && key !== 'rotation' && key !== 'showLabels' && key !== 'sticky' && !Object.hasOwn(defaultWidgetSettings, key))) throw new Error('Invalid widget settings');
  const { view, rotation, showLabels, sticky, theme, layout, showHeader, limit, pinned, hidden } = input as Partial<WidgetSettings>;
  if (view !== undefined && (typeof view !== 'string' || !Object.hasOwn(views,view))) throw new Error('Invalid view');
  if (rotation !== undefined && (!rotation || typeof rotation !== 'object' ||
      Object.keys(rotation).some(k => k !== 'minutes' && k !== 'views') ||
      !Number.isInteger(rotation.minutes) || rotation.minutes < 1 || rotation.minutes > 1440 || !Array.isArray(rotation.views) ||
      rotation.views.length < 2 || rotation.views.length > Object.keys(views).length ||
      new Set(rotation.views).size !== rotation.views.length ||
      rotation.views.some(v => typeof v !== 'string' || !Object.hasOwn(views,v)))) throw new Error('Invalid rotation');
  if (showLabels !== undefined && typeof showLabels !== 'boolean') throw new Error('Invalid label setting');
  if (sticky !== undefined && typeof sticky !== 'boolean') throw new Error('Invalid sticky note setting');
  if ((theme !== 'midnight' && theme !== 'paper' && theme !== 'forest') ||
      (layout !== 'compact' && layout !== 'comfortable') || typeof showHeader !== 'boolean' ||
      (limit !== 1 && limit !== 2 && limit !== 3) || !validSlugs(pinned) || !validSlugs(hidden) ||
      pinned.some(slug => hidden.includes(slug))) throw new Error('Invalid widget settings');
  return { ...(showLabels !== undefined ? {showLabels} : {}), ...(sticky !== undefined ? {sticky} : {}), ...(view ? {view} : {}), ...(rotation ? {rotation} : {}), theme, layout, showHeader, limit, pinned: [...pinned], hidden: [...hidden] };
}

export function visibleOnWidget({fm,error}: Item) {
  return !error && !fm.private && !fm.confidential && (fm.tags == null || (Array.isArray(fm.tags) &&
      !fm.tags.some(tag => typeof tag !== 'string' || /^(private|confidential|privé|confidentiel|no-widget)$/i.test(tag.trim()))));
}

export function widgetCandidates(items: Item[], today: string) {
  return todayTasks(items.filter(item => visibleOnWidget(item) &&
    /^tasks\/[^/.][^/]*\.md$/.test(item.path) && typeof item.fm.title === 'string' && item.fm.title.trim()), today);

}

/** Today's tasks shown on the phone, in their order there. */
export function selectWidgetTasks(items: Item[], settings: WidgetSettings, today: string): Item[] {
  const hidden = new Set(settings.hidden);
  const order = new Map(settings.pinned.map((slug, index) => [slug, index]));
  const rank = (item: Item) => order.get(slugOf(item.path)) ?? order.size;
  return widgetCandidates(items, today)
    .filter(item => !hidden.has(slugOf(item.path)))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, settings.limit);
}

export function selectWidgetTitles(items: Item[], settings: WidgetSettings, today: string): string[] {
  return selectWidgetTasks(items, settings, today)
    .map(({ fm }) => String(fm.title).replace(/\s+/g, ' ').trim());
}
