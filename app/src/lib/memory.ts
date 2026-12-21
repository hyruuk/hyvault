import { addDays, datePart, isDate, nowIn } from '../../shared/dates';
import type { Item } from '../../shared/types';
import { fileHref, fileTitle, linkedHrefs } from './data';
import { withoutCode } from './links';
import { excerpt } from './text';

export const fileKinds: Record<string, string> = {
  journal: 'Journal', brief: 'Brief', note: 'Note', task: 'Task', project: 'Project',
  handoff: 'Message', capture: 'Capture', watch: 'Watch',
};

const fields: Record<string, string> = {
  date: 'Daily entry', done: 'Completed', picked: 'Picked', dropped: 'Composted',
  created: 'Created', updated: 'Updated', proposed: 'Suggested', scheduled: 'Scheduled',
  due: 'Due', follow_up: 'Follow-up', resume: 'Resume', last_run: 'Last run',
  next_run: 'Planned run', next_reminder: 'Reminder',
};

export function memoryDay(value: unknown, zone = 'UTC'): string | undefined {
  if (!isDate(value)) return;
  const date = datePart(value);
  if (date < '1000-01-01' || date > '9999-12-31' || addDays(date, 0) !== date) return;
  if (value.includes('T') && /(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
    const time = new Date(value);
    if (!Number.isNaN(time.getTime())) return nowIn(zone, time).date;
  }
  return date;
}

export interface MemoryEntry {
  item: Item;
  reasons: Set<string>;
  preview: string;
}

export function buildMemory(items: Item[], today: string, zone: string) {
  const days = new Map<string, Map<string, MemoryEntry>>();
  const files = new Map(items.map((item) => [fileHref(item), item]));
  const paths = new Map(items.map((item) => [item.path, item]));
  const add = (date: string | undefined, item: Item | undefined, reason: string, context = '') => {
    if (!date || date > today || !item) return;
    const entries = days.get(date) ?? new Map<string, MemoryEntry>();
    const entry = entries.get(item.path) ?? { item, reasons: new Set<string>(), preview: '' };
    entry.reasons.add(reason);
    if (context && !entry.preview) entry.preview = excerpt(context, 160);
    entries.set(item.path, entry);
    days.set(date, entries);
  };

  for (const item of items) {
    const fm = item.fm;
    for (const [field, label] of Object.entries(fields)) {
      if (field === 'date' && item.type === 'journal') continue;
      add(memoryDay(fm[field], zone), item, label);
    }
    const text = withoutCode(item.body);
    for (const line of text.split('\n')) {
      for (const match of line.matchAll(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g)) {
        add(memoryDay(match[0]), item, 'Mentioned', line);
      }
    }
    const from = String(fm.migrated_from ?? '').match(/\/(\d{4}-\d\d-\d\d)\.md$/i);
    if (from && item.type !== 'journal') add(memoryDay(from[1]), item, 'Source journal');
    if (item.type === 'journal' || item.type === 'brief') {
      const date = memoryDay(fm.date, zone) ?? memoryDay(fm.created, zone);
      const journal = item.type === 'journal';
      add(date, item, journal ? 'Journal' : 'Daily entry');
      for (const href of linkedHrefs(items, item)) add(date, files.get(href), journal ? 'In journal' : 'In brief');
      if (Array.isArray(fm.proposed)) {
        for (const slug of fm.proposed) add(date, paths.get(`tasks/${slug}.md`), 'Suggested');
      }
    }
    if (item.type === 'handoff') {
      const date = memoryDay(fm.created, zone);
      for (const key of ['task_path', 'note_path']) add(date, paths.get(String(fm[key])), 'Discussed');
    }
  }
  return days;
}

export function memoryTitle(item: Item) {
  if (item.type === 'journal') return 'Daily journal';
  if (item.type === 'brief' && typeof item.fm.kind === 'string') return item.fm.kind[0].toUpperCase() + item.fm.kind.slice(1) + ' brief';
  if (item.type === 'capture') return excerpt(item.body, 80) || 'Capture';
  return fileTitle(item);
}
