// Calendar dates as 'YYYY-MM-DD' strings. All arithmetic is done in UTC on
// the date alone, so it never depends on the machine's timezone.

export const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Dow = (typeof DOW)[number];

function toDate(d: string): Date {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

function fromDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s);
}

/** The date part of a date or date-time string. */
export function datePart(s: string): string {
  return s.slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const dt = toDate(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fromDate(dt);
}

/** Day of week, 0 = Sunday. */
export function dayOfWeek(d: string): number {
  return toDate(d).getUTCDay();
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function ymd(year: number, month1: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Next date strictly after `d` that falls on `dow` (0 = Sunday). */
export function nextDow(d: string, dow: number): string {
  const delta = ((dow - dayOfWeek(d) + 7) % 7) || 7;
  return addDays(d, delta);
}

/** Today's date and time in a timezone (default UTC). */
export function nowIn(timeZone = 'UTC', at: Date = new Date()): { date: string; time: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const time = `${get('hour')}:${get('minute')}`;
  return { date, time, hour: Number(get('hour')) };
}
