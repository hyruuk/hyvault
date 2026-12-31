// What the assistant changed in the vault, read from its commits.

import { isContentPath } from './paths';

export interface ChangeSummary {
  commit: string;
  /** commit subject without the author prefix */
  text: string;
  /** ISO 8601 with offset, as GitHub gives it */
  at: string;
}

export interface ChangedFile {
  path: string;
  kind: 'added' | 'edited' | 'removed';
  /** blob the commit left behind, null when it removed the file */
  sha: string | null;
  /** the lines that changed, as a unified diff without its headers */
  diff?: string;
}

/** Files of one undo: each costs two GitHub calls, and a Worker request has at most 50. */
export const UNDO_BATCH = 18;

/** Messages, briefs and watch logs record what happened: undoing them would not take it back. */
const RECORDS = /^(handoff|briefs|watches)\//;

export const canUndoPath = (path: string) => isContentPath(path) && !RECORDS.test(path);

/** Whether a file is still exactly as the commit left it. `current`: its blob now, undefined when there is none. */
export const untouchedSince = (f: ChangedFile, current: string | undefined) => (f.sha === null ? current === undefined : current === f.sha);

/** « agent: file the seeds » → « File the seeds » */
export function commitText(message: string, author: string): string | null {
  const subject = message.split('\n')[0].trim();
  if (!subject.startsWith(`${author}:`)) return null;
  const text = subject.slice(author.length + 1).trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : null;
}
