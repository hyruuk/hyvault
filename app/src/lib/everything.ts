// One search for every kind of file.

import type { Item } from '../../shared/types';
import { fileTitle } from './data';
import { buildSearch, search, type Hit, type SearchIndex } from './search';

export const TYPES = { note: 'Notes', task: 'Tasks', project: 'Projects', journal: 'Journal', other: 'Other' } as const;
export type FileKind = keyof typeof TYPES;
export const typeOf = (it: Item): FileKind => (it.type in TYPES ? it.type as FileKind : 'other');

export const dateOf = (it: Item) => String(it.fm.updated ?? it.fm.date ?? it.fm.created ?? '');

/** Finished, archived and automatic files are found too, after the others. */
function weight(it: Item): number {
  if (it.path.startsWith('archive/')) return 0.3;
  if (typeOf(it) === 'other') return 0.5;
  return it.type === 'task' && ['done', 'dropped'].includes(String(it.fm.status)) ? 0.6 : 1;
}

let cache: { items: Item[]; index: SearchIndex } | null = null;
function indexOf(items: Item[]): SearchIndex {
  if (cache?.items !== items) cache = { items, index: buildSearch(items, fileTitle) };
  return cache.index;
}

export function searchVault(items: Item[], q: string, type?: FileKind | ''): Hit[] {
  return search(indexOf(items), q, (it) => (!type || typeOf(it) === type ? weight(it) : 0))
    .sort((a, b) => Number(!!a.close) - Number(!!b.close) || b.score - a.score || dateOf(b.item).localeCompare(dateOf(a.item)) || a.title.localeCompare(b.title, 'en'));
}
