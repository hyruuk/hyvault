// How the phone names what it shows. A reference says nothing about the file
// and stays the same when the vault changes, unlike a line number.

import type { Item } from './types';

/** `t…` for a task, which has a box to tick; `n…` for anything else, which only opens. */
export const REF = /^[tn][0-9a-f]{16}$/;

async function short(name: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('widget/' + name));
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `l…` for a line of the assistant's note that is there to be read: it has nothing to tick, and can be put away. */
export const LINE = /^l[0-9a-f]{16}$/;
export const lineRef = async (path: string, raw: string) => 'l' + await short(path + '\n' + raw);

export async function itemRef(item: Pick<Item, 'path' | 'type'>): Promise<string> {
  return (item.type === 'task' && item.path.startsWith('tasks/') ? 't' : 'n') + await short(item.path);
}

/** A page of the dashboard that lists several files, such as `themes/garden`. */
export const pageRef = async (page: string) => 'n' + await short('#/' + page);

export async function findRef<T extends Pick<Item, 'path' | 'type'>>(items: T[], ref: string): Promise<T | undefined> {
  if (!REF.test(ref)) return undefined;
  const refs = await Promise.all(items.map(itemRef));
  return items[refs.indexOf(ref)];
}
