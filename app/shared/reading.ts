import type { Item } from './types';
import { visibleOnWidget } from './widget';

export const sources = {
  paper:'Papers', book:'Books', talk:'Talks', conference:'Conferences', course:'Courses', other:'Other readings',
} as const;
export type ReadingType = keyof typeof sources;

// Explicit classification wins. Older imports have only a folder or tags.
export function readingType({fm,path}: Item): ReadingType {
  const type = fm.reading_type;
  if (typeof type === 'string' && Object.hasOwn(sources,type)) return type as ReadingType;
  const tags = Array.isArray(fm.tags) ? fm.tags.map(t=>String(t).toLowerCase()) : [];
  if (/\/talks\/[A-Z]{2,12} +(?:19|20)\d{2}\.md$/.test(path) || tags.some(t=>['conference','conférence','congress','congrès'].includes(t)) ||
      /\/conferences?\/|\/[^/]*\bconference\b[^/]*\.md$/.test(path.toLowerCase())) return 'conference';
  if (tags.some(t=>['course','cours','lecture'].includes(t))) return 'course';
  if (path.includes('/talks/') || tags.includes('talk')) return 'talk';
  if (tags.some(t=>['book','livre'].includes(t))) return 'book';
  if (fm.doi || fm.citekey || tags.some(t=>['paper','article'].includes(t))) return 'paper';
  return 'other';
}

export function readingGroups(items:Item[]) {
  const groups = new Map((Object.keys(sources) as ReadingType[]).map(k=>[k,[] as Item[]]));
  for (const item of items) {
    if (item.type !== 'note' || item.fm.kind !== 'literature' ||
        !/^notes\/literature\/(?!.*\/\.)[^.].*\.md$/.test(item.path) || !visibleOnWidget(item)) continue;
    groups.get(readingType(item))!.push(item);
  }
  return [...groups].filter(([,notes])=>notes.length).map(([id,notes])=>({
    id,
    label:sources[id],
    notes:notes.sort((a,b)=>String(b.fm.created ?? '').localeCompare(String(a.fm.created ?? '')) || a.path.localeCompare(b.path)),
  }));
}
