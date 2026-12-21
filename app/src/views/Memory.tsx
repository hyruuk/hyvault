import { useMemo, useState } from 'preact/hooks';
import { addDays, dayOfWeek, daysInMonth, ymd } from '../../shared/dates';
import type { Item } from '../../shared/types';
import { Empty, Icon } from '../components/ui';
import { fileHref } from '../lib/data';
import { fullDate, longDate, monthYear } from '../lib/format';
import { buildMemory, fileKinds, memoryDay, memoryTitle } from '../lib/memory';
import { noteExcerpt } from '../lib/text';
import { clock, useStore } from '../store';
import './memory.css';

const href = (date: string) => `#/memory/${date}`;
const order = Object.keys(fileKinds);
const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export function Memory({ items, sub }: { items: Item[]; sub: string }) {
  const today = clock().date;
  const zone = String(useStore().snap?.config.timezone || 'UTC');
  const history = useMemo(() => buildMemory(items, today, zone), [items, today, zone]);
  const dates = [...history.keys()].sort();
  const requested = memoryDay(sub);
  const selected = requested && requested <= today ? requested : dates.findLast((d) => d < today) ?? today;
  const entries = [...(history.get(selected)?.values() ?? [])].sort((a, b) =>
    order.indexOf(a.item.type) - order.indexOf(b.item.type) || memoryTitle(a.item).localeCompare(memoryTitle(b.item)));
  const earlier = dates.findLast((d) => d < selected);
  const later = dates.find((d) => d > selected);
  const [year, month] = selected.split('-').map(Number);
  const first = ymd(year, month, 1);
  const prevMonth = addDays(first, -1);
  const nextMonth = addDays(first, daysInMonth(year, month));
  const [filter, setFilter] = useState({ date: '', kind: '' });
  const kind = filter.date === selected ? filter.kind : '';
  const kinds = [...new Set(entries.map(({ item }) => item.type))];

  return (
    <div class="memory">
      <aside aria-label="Choose a day">
        <h1>Memory</h1>
        <div class="memory-month">
          <a href={href(prevMonth)} aria-label="Previous month"><Icon name="chevron" size={16} /></a>
          <strong>{monthYear(first)}</strong>
          {nextMonth <= today ? <a href={href(nextMonth)} aria-label="Next month"><Icon name="chevron" size={16} /></a> : <span />}
        </div>
        <div class="calendar">
          {weekdays.map((day) => <small key={day}>{day}</small>)}
          {Array.from({ length: daysInMonth(year, month) }, (_, i) => {
            const d = ymd(year, month, i + 1);
            const style = i === 0 ? { gridColumnStart: String((dayOfWeek(d) + 6) % 7 + 1) } : undefined;
            return d > today ? <span key={d} style={style}>{i + 1}</span> : (
              <a key={d} style={style} href={href(d)} class={history.has(d) ? 'recorded' : ''}
                aria-current={selected === d ? 'date' : undefined} aria-label={fullDate(d) + (history.has(d) ? ', with entries' : '')}>
                {i + 1}
              </a>
            );
          })}
        </div>
        <div class="memory-jump">
          <input type="date" aria-label="Jump to date" value={selected} max={today} min="1000-01-01"
            onChange={(e) => {
              const d = e.currentTarget.value;
              if (memoryDay(d) && d <= today) location.hash = href(d);
            }} />
          <a href={href(today)}>Today</a>
        </div>
      </aside>
      <section aria-labelledby="memory-date">
        <div class="memory-days">
          {earlier ? <a href={href(earlier)} title={fullDate(earlier)}>← Earlier entry</a> : <span />}
          {later && <a href={href(later)} title={fullDate(later)}>Later entry →</a>}
        </div>
        <h2 id="memory-date">{longDate(selected, today)}</h2>
        {kinds.length > 1 && (
          <div class="memory-filters" aria-label="Filter by type">
            {['', ...kinds].map((type) => (
              <button type="button" key={type} aria-pressed={kind === type}
                onClick={() => setFilter({ date: selected, kind: type })}>{type ? fileKinds[type] ?? type : 'All'}</button>
            ))}
          </div>
        )}
        {!entries.length && <Empty>No files linked to this day. Choose an underlined date to explore.</Empty>}
        <ul>
          {entries.filter(({ item }) => !kind || kind === item.type).map(({ item, reasons, preview }) => {
            const summary = preview || noteExcerpt(item.body, 140);
            return (
              <li key={item.path}>
                <a class="memory-entry" href={fileHref(item)} title={item.path}>
                  <small>{[fileKinds[item.type] ?? item.type, ...[...reasons].filter((r) => r !== fileKinds[item.type])].join(' · ')}</small>
                  <strong>{memoryTitle(item)}</strong>
                  {summary && item.type !== 'capture' && <span>{summary}</span>}
                </a>
              </li>
            );
          })}
        </ul>
        <p class="muted small">Based on dates and links in your vault. Opens the current version of each file.</p>
      </section>
    </div>
  );
}
