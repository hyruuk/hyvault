// Folder rules and file names from AGENTS.md.

/** Top-level folders that hold content items (Markdown). */
export const CONTENT_FOLDERS = ['inbox', 'tasks', 'projects', 'notes', 'admin', 'journal', 'watches', 'handoff', 'briefs', 'archive'] as const;

const TYPE_BY_FOLDER: Record<string, string> = {
  inbox: 'capture',
  tasks: 'task',
  projects: 'project',
  notes: 'note',
  admin: 'note',
  journal: 'journal',
  watches: 'watch',
  handoff: 'handoff',
  briefs: 'brief',
};

/** Folder of each note kind (reference notes about paperwork go to admin/). */
export const NOTE_FOLDER: Record<string, string> = {
  fleeting: 'notes/fleeting',
  permanent: 'notes/permanent',
  literature: 'notes/literature',
  draft: 'notes/drafts',
  personal: 'notes/personal',
  reference: 'notes/reference',
  admin: 'admin',
};

function cleanPath(path: string): string | null {
  if (!path || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return null;
  const parts = path.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.startsWith('.'))) return null;
  return path;
}

/** A Markdown item in a content folder (what the snapshot keeps and the API may write). */
export function isContentPath(path: string): boolean {
  if (!cleanPath(path) || !path.endsWith('.md')) return false;
  const top = path.split('/')[0];
  return (CONTENT_FOLDERS as readonly string[]).includes(top) && path.includes('/');
}

export function isKnowledgePath(path: string): boolean {
  return /^knowledge\/[^/]+\.json$/.test(path);
}

/** Photos have a folder of their own, by year. */
export const PICTURES = 'attachments';
/** Keeps them out of the archive that a dashboard or an app downloads after each change: they are read one by one. */
export const PICTURES_RULE = { path: `${PICTURES}/.gitattributes`, content: '* export-ignore\n' };

/** A photo that the app may add. */
export const isNewPicture = (path: string) => /^attachments\/\d{4}\/\d{8}-\d{6}-[a-z0-9]{4}\.jpg$/.test(path);
/** A picture kept anywhere in the vault. */
export const isPicture = (path: string) => !!cleanPath(path) && /\.(?:jpe?g|png|webp|gif)$/i.test(path);

/** `date` YYYY-MM-DD, `time` HH:MM:SS, and a few letters for two photos of the same second. */
export function picturePath(date: string, time: string, letters: string): string {
  return `${PICTURES}/${date.slice(0, 4)}/${date.replace(/-/g, '')}-${time.replace(/:/g, '')}-${letters}.jpg`;
}

/** Where a picture named in a file is: from the top of the vault (`/attachments/…`), or beside the file. */
export function pictureIn(file: string, src: string): string | null {
  let name: string;
  try { name = decodeURIComponent(src.split(/[?#]/)[0]); } catch { return null; }
  const parts = name.startsWith('/') ? [] : file.split('/').slice(0, -1);
  for (const part of name.replace(/^\//, '').split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop(); }
    else if (part !== '.') parts.push(part);
  }
  const path = parts.join('/');
  return isPicture(path) ? path : null;
}

export function guessType(path: string): string {
  return TYPE_BY_FOLDER[path.split('/')[0]] ?? 'unknown';
}

/** Lowercase ASCII words joined by hyphens. */
export function slugify(text: string, maxLen = 48): string {
  const base = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (base.length <= maxLen) return base || 'sans-titre';
  const cut = base.slice(0, maxLen + 1);
  const at = cut.lastIndexOf('-');
  return (at > 10 ? cut.slice(0, at) : base.slice(0, maxLen)).replace(/-+$/, '');
}

/** A note title safe as a file name (AGENTS.md: avoid / \ : * ? " < > | # ^ [ ]). */
export function noteTitle(text: string, maxLen = 80): string {
  const t = text
    .replace(/[/\\:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
  if (t.length <= maxLen) return t || 'Untitled';
  const cut = t.slice(0, maxLen);
  const at = cut.lastIndexOf(' ');
  return (at > 20 ? cut.slice(0, at) : cut).trim();
}

/** First non-empty line of a text, without Markdown list or heading marks. */
export function firstLine(text: string): string {
  const line = text.split('\n').map((l) => l.trim()).find((l) => l) ?? '';
  return line.replace(/^(#+|[-*]|\d+\.)\s+/, '');
}

const LEAD_LABEL = /^(?:id[ée]e|idea|note|t[âa]che|task|todo|rappel)\s*[:—–-]\s*/i;

/**
 * A title proposed for a capture: its first sentence, without a leading
 * “Idea:”, at most `max` characters cut at a word boundary, capitalised,
 * without trailing punctuation.
 */
export function proposeTitle(text: string, max = 60): string {
  let t = firstLine(text).replace(LEAD_LABEL, '').trim();
  const end = t.search(/[.!?…](\s|$)/);
  if (end > 0) t = t.slice(0, end + (t[end] === '?' ? 1 : 0));
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length > max) {
    const cut = t.slice(0, max + 1);
    const at = cut.lastIndexOf(' ');
    t = at > max / 3 ? cut.slice(0, at) : t.slice(0, max);
  }
  // no dangling punctuation nor a dangling little word (“…, of”)
  for (let prev = ''; prev !== t; ) {
    prev = t;
    t = t.replace(/[\s,;:—–-]+$/, '').replace(/\s+(?:à|a|de|du|des|et|le|la|les|un|une|pour|par|sur|avec|en|au|aux|the|of|and|to|for|with|in|on)$/i, '');
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Add -2, -3… before the extension until the path is free. */
export function uniquePath(path: string, taken: (p: string) => boolean): string {
  if (!taken(path)) return path;
  const dot = path.lastIndexOf('.');
  const [stem, ext] = dot > path.lastIndexOf('/') ? [path.slice(0, dot), path.slice(dot)] : [path, ''];
  for (let i = 2; ; i++) {
    const p = `${stem}-${i}${ext}`;
    if (!taken(p)) return p;
  }
}

/** 'YYYY-MM-DD' + 'HH:MM' → 'YYYYMMDD-HHMM' */
export function stamp(date: string, time: string): string {
  return `${date.replace(/-/g, '')}-${time.replace(':', '')}`;
}

export function handoffPath(date: string, time: string, from: string, to: string, subject: string): string {
  // short role in names: code@device → code (AGENTS.md)
  const who = (s: string) => s.split('@')[0];
  return `handoff/${stamp(date, time)}-${who(from)}-to-${who(to)}-${slugify(subject, 40)}.md`;
}

export function journalPath(date: string): string {
  return `journal/${date.slice(0, 4)}/${date}.md`;
}
