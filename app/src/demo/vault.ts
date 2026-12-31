// The invented vault of the public demo: demo/vault.txt and demo/history.txt,
// with their dates counted from today.

import { addDays, nowIn } from '../../shared/dates';

/** Path to text; null where a file did not exist. */
export type Files = Map<string, string | null>;
export interface Past { message: string; at: Date; before: Files }

/** `{{-3}}` is three days ago, `{{-3 file}}` the same day in a file name, `{{-3 year}}` its year, `{{zone}}` the time zone. */
export function fill(text: string, today: string, zone: string): string {
  return text.replaceAll('{{zone}}', zone).replace(/\{\{([+-]?\d+)(?: (file|year))?\}\}/g, (_, days: string, form?: string) => {
    const date = addDays(today, Number(days));
    return form === 'file' ? date.replaceAll('-', '') : form === 'year' ? date.slice(0, 4) : date;
  });
}

function blocks(text: string): Files {
  return new Map(text.split(/^=== /m).slice(1).map((block): [string, string | null] => {
    const at = block.indexOf('\n');
    const content = block.slice(at + 1);
    return [block.slice(0, at), content === '(none)\n' ? null : content];
  }));
}

/** The files as they are now, and what the assistant changed, newest first, with the files as they were before. */
export function demoVault(vault: string, history: string, zone: string, now = new Date()): { files: Files; past: Past[] } {
  const { date: today } = nowIn(zone, now);
  const past = fill(history, today, zone).split(/^@@@ /m).slice(1).map((entry, i): Past => {
    const [, date, time, message] = /^(\S+) (\S+) (.+)\n/.exec(entry)!;
    // The clock of the visitor may be before the hour in the story.
    const at = Math.min(Date.parse(`${date}T${time}:00`), now.getTime() - (i + 1) * 60_000);
    return { message, at: new Date(at), before: blocks(entry) };
  });
  return { files: blocks(fill(vault, today, zone)), past };
}
