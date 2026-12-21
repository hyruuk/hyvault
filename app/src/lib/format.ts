// English date labels. Dates are 'YYYY-MM-DD' strings, formatted in UTC so the
// browser's timezone never shifts them.

import { addDays, daysBetween } from '../../shared/dates';

const utc = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
};
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts });

const F_LONG = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const F_LONG_Y = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const F_DAY_MONTH = fmt({ day: 'numeric', month: 'long' });
const F_SHORT = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const F_WEEKDAY = fmt({ weekday: 'long' });
const F_MONTH_YEAR = fmt({ month: 'long', year: 'numeric' });
const F_DAY_MONTH_YEAR = fmt({ day: 'numeric', month: 'long', year: 'numeric' });

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "dimanche 20 décembre" (with the year when not the current one) */
export function longDate(d: string, today?: string): string {
  return (today && d.slice(0, 4) !== today.slice(0, 4) ? F_LONG_Y : F_LONG).format(utc(d));
}

/** "20 décembre" */
export function dayMonth(d: string): string {
  return F_DAY_MONTH.format(utc(d));
}

/** "aujourd'hui", "demain", "mardi", "mar. 5 janv." */
export function relDay(d: string, today: string): string {
  const n = daysBetween(today, d.slice(0, 10));
  if (n === 0) return "today";
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n > 1 && n < 7) return `${F_WEEKDAY.format(utc(d))} ${utc(d).getUTCDate()}`;
  return F_SHORT.format(utc(d)).replace(/\.$/, '');
}

/** "aujourd'hui à 08:15", "hier à 18:02", "18 déc. à 08:15" for date-times. */
export function when(dt: string | undefined, today: string): string {
  if (!dt) return '';
  const day = relDay(dt, today);
  const time = dt.length >= 16 ? dt.slice(11, 16) : '';
  return time ? `${day} at ${clockTime(time)}` : day;
}

/** "08:15" → "8 h 15" */
export function clockTime(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return `${Number(h)}:${m}`;
}

/** Diminishing steps leave room for more completions without a target. */
export function sunRise(completed: number): number {
  return completed / (completed + 3);
}

/** A few useful "plus tard" dates. */
export function laterChoices(today: string): Array<{ label: string; date: string }> {
  const tomorrow = addDays(today, 1);
  const dow = utc(today).getUTCDay();
  const nextMonday = addDays(today, (1 - dow + 7) % 7 || 7);
  const out = [{ label: 'Tomorrow', date: tomorrow }];
  if (nextMonday !== tomorrow) out.push({ label: dow === 5 || dow === 6 ? 'Monday' : 'Next Monday', date: nextMonday });
  out.push({ label: 'In a week', date: addDays(today, 7) });
  out.push({ label: 'In a month', date: addDays(today, 30) });
  return out;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "mars 2023" */
export function monthYear(d: string): string {
  return F_MONTH_YEAR.format(utc(d));
}

/** "16 mars 2023", or "16 mars" in the current year. */
export function fullDate(d: string, today?: string): string {
  return (today && d.slice(0, 4) === today.slice(0, 4) ? F_DAY_MONTH : F_DAY_MONTH_YEAR).format(utc(d));
}

/** For lists: "aujourd'hui", "hier", "16 mars" this year, "mars 2023" before. */
export function noteWhen(d: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
  const n = daysBetween(d.slice(0, 10), today);
  if (n === 0) return "today";
  if (n === 1) return 'yesterday';
  return d.slice(0, 4) === today.slice(0, 4) ? dayMonth(d) : monthYear(d);
}

/** « en pause jusqu’au 1er mars » (with the year when not the current one). */
export function pausedUntil(d: string, today?: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return 'paused';
  return `paused until ${fullDate(d, today)}`;
}
