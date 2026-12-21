import type { Item } from '../../shared/types';
import { fileBacklinks, fileHref, fileTitle } from '../lib/data';
import { linkContext, linkKey } from '../lib/links';

export function Backlinks({ item, items }: { item: Item; items: Item[] }) {
  const back = fileBacklinks(items, item);
  if (!back.length && item.type !== 'note') return null;
  const keys = [linkKey(item.path), linkKey(fileTitle(item))];
  return (
    <section class="aside-block">
      <h2 class="aside-title">Backlinks</h2>
      {!back.length && <p class="aside-empty">No files link here yet.</p>}
      <ul class="aside-list">
        {back.map((b) => {
          const ctx = linkContext(b.body, keys, 120);
          return (
            <li key={b.path}>
              <a href={fileHref(b)}>{fileTitle(b)}</a>
              {ctx && ctx !== fileTitle(item) && <span class="aside-ctx">{ctx}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
