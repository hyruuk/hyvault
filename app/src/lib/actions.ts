import { OWNER_ID, AGENT_ID } from '../roles';
// User actions → frontmatter patches and commit messages.

import { mergeLinks, unlockedBy, wouldLoop } from '../../shared/chains';
import { applyPatch, serializeFile, type FrontmatterPatch } from '../../shared/frontmatter';
import { firstLine, handoffPath, journalPath, NOTE_FOLDER, noteTitle, picturePath, proposeTitle, slugify, stamp, uniquePath } from '../../shared/paths';
import { donePatch, dropPatch, keepPatch, laterPatch, mergeTaskResult, needsReview, pickPatch, pinPatch, revivePatch, slugOf, titleOf, unpickPatch, unpinPatch, waitingPatch } from '../../shared/tasks';
import { setStep } from '../../shared/steps';
import type { Item } from '../../shared/types';
import { wordsOf } from '../../shared/words';
import { paperKey } from '../../shared/refused';
import { clock, commitChanges, configValue, createItem, getState, localItem, patchItem, pathTaken, refusePair, refusePaper, toast } from '../store';
import { existingLiterature, literatureNote, literatureTitle, type Paper } from './knowledge';
import { fileTitle, incoming, taskHref } from './data';
import { appendLink, appendParagraph, noteTitleOf } from './links';
import { remember } from './photo';
import { shortTitle } from './text';

const words = () => wordsOf(configValue('language', 'en'));

const q = (s: string) => `"${s.length > 60 ? s.slice(0, 57) + '…' : s}"`;

function decideTask(t: Item, patch: FrontmatterPatch, message: string) {
  return patchItem(t.path, needsReview(t) ? { ...patch, review: null } : patch, message);
}

export const pickTask = (t: Item) => {
  const c = clock();
  return decideTask(t, pickPatch(c.date, c.now), `pick task ${q(titleOf(t))}`);
};
/** Done, then a word about the step(s) of its chain that this unlocks. */
export const doneTask = async (t: Item) => {
  const c = clock();
  const patch = donePatch(t.fm, c.date, c.now);
  const next = unlockedBy(getState().snap?.items ?? [], t, patch, c.date);
  const ok = await decideTask(t, patch, `done task ${q(titleOf(t))}`);
  if (ok && next.length === 1) toast(`Next: “${shortTitle(titleOf(next[0]))}”.`, 6000, { href: taskHref(next[0]), label: 'open' });
  else if (ok && next.length) {
    const names = next.slice(0, 3).map((n) => `“${shortTitle(titleOf(n), 32)}”`);
    toast(`Next: ${names.join(', ')}${next.length > 3 ? ` and ${next.length - 3} more` : ''}.`, 8000, { href: taskHref(t), label: 'see steps' });
  }
  return ok;
};
export const laterTask = (t: Item, date: string) => decideTask(t, laterPatch(date, clock().now), `snooze task ${q(titleOf(t))} to ${date}`);
export const dropTask = (t: Item) => {
  const c = clock();
  return decideTask(t, dropPatch(c.date, c.now), `drop task ${q(titleOf(t))} to the compost`);
};
export const reviveTask = (t: Item) => decideTask(t, revivePatch(clock().now), `bring back task ${q(titleOf(t))}`);
export const unpickTask = (t: Item) => decideTask(t, unpickPatch(clock().now, t.fm), `put task ${q(titleOf(t))} back in the backlog`);
export const pinTask = (t: Item) => decideTask(t, pinPatch(clock().now), `pin task ${q(titleOf(t))} to Today`);
export const unpinTask = (t: Item) => decideTask(t, unpinPatch(clock().now), `unpin task ${q(titleOf(t))} from Today`);
export const waitTask = (t: Item, who: string, followUp?: string) => decideTask(t, waitingPatch(who, followUp, clock().now), `task ${q(titleOf(t))} waits on ${who}`);
/** « Garder »: confirmed as it is, `updated` only. */
export const keepTask = (t: Item) => decideTask(t, keepPatch(clock().now), `keep task ${q(titleOf(t))}`);

/** Set (or clear, with null) the task that must be finished before this one. Refuses to close a loop. */
export function setTaskAfter(t: Item, after: string | null): Promise<boolean> {
  if (after && wouldLoop(getState().snap?.items ?? [], t, after)) return Promise.resolve(false);
  return patchItem(t.path, { after, updated: clock().now }, after ? `task ${q(titleOf(t))} comes after ${after}` : `task ${q(titleOf(t))} no longer follows another`);
}

const held = (path: string) => getState().snap!.items.find((i) => i.path === path)!;

/** The file goes (git history keeps it). */
export function deleteTask(t: Item): Promise<boolean> {
  return commitChanges([{ path: t.path, content: null, from: t }], `delete task ${q(titleOf(t))}`, (items) => items.filter((i) => i.path !== t.path));
}

/** `source` goes into `target` (see mergeTaskResult), its place in a chain too (mergeLinks), and is deleted, in one commit. */
export function mergeTask(source: Item, target: Item): Promise<boolean> {
  const { now } = clock();
  const { fm, body } = mergeTaskResult(source, target, now, words());
  const links = mergeLinks(getState().snap?.items ?? [], source, target);
  if (links.has(target.path)) fm.after = links.get(target.path);
  links.delete(target.path);
  return commitChanges(
    [
      { path: target.path, fm, body, from: target },
      { path: source.path, content: null, from: source },
      ...[...links].map(([path, after]) => ({ path, fm: { after, updated: now }, from: held(path) })),
    ],
    `merge task ${q(titleOf(source))} into ${q(titleOf(target))}`,
    (items) => items.filter((i) => i.path !== source.path).map((i) => (i.path === target.path ? { ...i, fm: applyPatch(i.fm, fm), body } : links.has(i.path) ? { ...i, fm: applyPatch(i.fm, { after: links.get(i.path), updated: now }) } : i)),
  );
}

export function addTask(title: string, project?: string, due?: string) {
  const c = clock();
  const path = uniquePath(`tasks/${slugify(title)}.md`, pathTaken);
  const fm = { type: 'task', title: title.trim(), status: 'open', project: project || undefined, due: due || undefined, created: c.now, source: 'app' };
  return createItem(path, fm, '', `add task ${q(title)}`);
}

// ------------------------------------------------------------------ projects and watches

export const setProjectStatus = (p: Item, status: string) => patchItem(p.path, { status, updated: clock().now }, `project ${q(titleOf(p))} → ${status}`);

/** Pause or resume: `status` changes (and `updated`, AGENTS.md rule 5). */
export const setWatchStatus = (w: Item, status: 'active' | 'paused') => patchItem(w.path, { status, updated: clock().now }, `${status === 'paused' ? 'pause' : 'resume'} watch ${q(titleOf(w))}`);

// ------------------------------------------------------------------ messages

function subjectFrom(text: string): string {
  const s = firstLine(text);
  return s.length > 70 ? s.slice(0, 67).replace(/\s+\S*$/, '') + '…' : s || 'Message';
}

/** New message from Owner; `replyTo` = the answered message (marked done in the same commit). */
export function sendMessage(text: string, opts: { to?: string; subject?: string; replyTo?: Item; task?: Item; note?: Item; answer?: string } = {}) {
  const c = clock();
  const { replyTo, task, note } = opts;
  // A follow-up before an agent replies goes to the original recipient.
  const recipient = replyTo?.fm.from === OWNER_ID ? replyTo.fm.to : replyTo?.fm.from;
  const to = opts.to ?? String(recipient ?? AGENT_ID);
  const body = note
    ? `${text.trim()}\n\nNote · [${noteTitleOf(note).replace(/[\[\]]/g, '')}](${note.path.split('/').map(encodeURIComponent).join('/').replaceAll('(', '%28').replaceAll(')', '%29')})`
    : task ? `${text.trim()}\n\nTask · [[${slugOf(task.path)}]]` : text.trim();
  const subject = opts.subject?.trim() || (replyTo ? `Re: ${String(replyTo.fm.subject ?? '').replace(/^Re: /, '')}` : subjectFrom(text));
  const path = uniquePath(handoffPath(c.date, c.time, OWNER_ID, to, subject), pathTaken);
  const fm = {
    type: 'handoff',
    from: OWNER_ID,
    to,
    subject,
    status: 'open',
    note_path: note?.path ?? replyTo?.fm.note_path,
    task_path: task?.path ?? replyTo?.fm.task_path,
    answer: opts.answer,
    reply_to: replyTo ? replyTo.path.replace(/^.*\//, '').replace(/\.md$/, '') : undefined,
    created: c.now,
    source: 'app',
  };
  const content = serializeFile(fm, body);
  if (!replyTo) return createItem(path, fm, body, `message to ${to} ${q(subject)}`);
  const closeOriginal = replyTo.fm.status === 'open' && incoming(replyTo);
  const done = { status: 'done', updated: c.now };
  return commitChanges([{ path, content }, ...(closeOriginal ? [{ path: replyTo.path, fm: done, from: replyTo }] : [])], `reply to ${q(String(replyTo.fm.subject ?? ''))}`, (items) => [
    ...items.map((i) => (closeOriginal && i.path === replyTo.path ? { ...i, fm: { ...i.fm, ...done } } : i)),
    localItem(path, content),
  ]);
}

/** One of the `choices` of a question, as a reply the assistant can act on. */
export async function answer(question: Item, choice: string): Promise<boolean> {
  const ok = await sendMessage(choice, { replyTo: question, answer: choice });
  if (ok) toast(`Answered “${choice}”.`);
  return ok;
}

/** Mark messages to Owner as done (one commit). */
export function markDone(messages: Item[], label: string) {
  const open = messages.filter((m) => m.fm.status === 'open');
  if (!open.length) return Promise.resolve(true);
  const paths = new Set(open.map((m) => m.path));
  const done = { status: 'done', updated: clock().now };
  return commitChanges(
    open.map((m) => ({ path: m.path, fm: done, from: m })),
    `mark ${q(label)} done`,
    (items) => items.map((i) => (paths.has(i.path) ? { ...i, fm: { ...i.fm, ...done } } : i)),
  );
}

// ------------------------------------------------------------------ inbox

export type CaptureHint = 'task' | 'note' | 'journal';

/** Quick capture: `inbox/YYYYMMDD-HHMM-<slug>.md`, type capture, source app. Resolves to its path. */
export async function addCapture(text: string, hint?: CaptureHint): Promise<string | null> {
  const c = clock();
  const t = text.trim();
  const path = uniquePath(`inbox/${stamp(c.date, c.time)}-${slugify(proposeTitle(t) || t)}.md`, pathTaken);
  const fm = { type: 'capture', created: c.now, source: 'app', hint };
  const ok = await createItem(path, fm, t, `capture ${q(firstLine(t))}`);
  return ok ? path : null;
}

const captureLabel = (c: Item) => q(firstLine(c.body) || c.path);

/** Capture → task, in one commit with the deletion of the capture. */
export function fileAsTask(capture: Item, title: string, project?: string) {
  const c = clock();
  const path = uniquePath(`tasks/${slugify(title)}.md`, pathTaken);
  const text = capture.body.trim();
  const rest = firstLine(text) === title.trim() ? text.split('\n').slice(1).join('\n').trim() : text;
  const content = serializeFile(
    {
      type: 'task',
      title: title.trim(),
      status: 'open',
      project: project || undefined,
      created: typeof capture.fm.created === 'string' ? capture.fm.created : c.now,
      updated: c.now,
      source: typeof capture.fm.source === 'string' ? capture.fm.source : 'app',
      tags: Array.isArray(capture.fm.tags) && capture.fm.tags.length ? capture.fm.tags : undefined,
    },
    rest,
  );
  return fileCapture(capture, path, content, `file capture ${captureLabel(capture)} as task`);
}

/** Capture → note of a kind ("admin" = reference note in admin/). */
export function fileAsNote(capture: Item, title: string, kind: string) {
  const c = clock();
  const folder = NOTE_FOLDER[kind] ?? 'notes/fleeting';
  const clean = noteTitle(title);
  const path = uniquePath(`${folder}/${clean}.md`, pathTaken);
  const created = typeof capture.fm.created === 'string' ? capture.fm.created : c.now;
  const id = created.replace(/\D/g, '').slice(0, 12).padEnd(14, '0');
  const content = serializeFile(
    {
      type: 'note',
      kind: kind === 'admin' ? 'reference' : kind,
      id: /^\d{14}$/.test(id) ? id : undefined,
      created,
      updated: c.now,
      source: typeof capture.fm.source === 'string' ? capture.fm.source : 'app',
      tags: Array.isArray(capture.fm.tags) && capture.fm.tags.length ? capture.fm.tags : undefined,
    },
    capture.body.trim(),
  );
  return fileCapture(capture, path, content, `file capture ${captureLabel(capture)} as ${kind} note`);
}

/** Capture → a paragraph of today's journal (created if needed). */
export function fileAsJournal(capture: Item, journal: Item | undefined) {
  const c = clock();
  const created = typeof capture.fm.created === 'string' ? capture.fm.created : '';
  const time = created.slice(0, 10) === c.date && created.length >= 16 ? created.slice(11, 16) : c.time;
  const para = `**${time}** — ${capture.body.trim()}`;
  const path = journalPath(c.date);
  const label = `file capture ${captureLabel(capture)} in the journal`;
  if (journal) {
    const body = journal.body.trimEnd() ? `${journal.body.trimEnd()}\n\n${para}\n` : `${para}\n`;
    return commitChanges(
      [
        { path, fm: { updated: c.now }, body, from: journal },
        { path: capture.path, content: null, from: capture },
      ],
      label,
      (items) => items.filter((i) => i.path !== capture.path).map((i) => (i.path === path ? { ...i, fm: { ...i.fm, updated: c.now }, body } : i)),
    );
  }
  const content = serializeFile({ type: 'journal', date: c.date, source: 'app' }, para);
  return fileCapture(capture, path, content, label);
}

async function fileCapture(capture: Item, path: string, content: string, message: string): Promise<string | null> {
  const ok = await commitChanges(
    [
      { path, content },
      { path: capture.path, content: null, from: capture },
    ],
    message,
    (items) => [...items.filter((i) => i.path !== capture.path), localItem(path, content)],
  );
  return ok ? path : null;
}

/**
 * The capture's text goes into an existing task or note (a paragraph at the
 * end, before a closing section of links), and the capture is
 * deleted, in one commit.
 */
export function mergeCapture(capture: Item, target: Item): Promise<boolean> {
  const c = clock();
  const body = appendParagraph(target.body, capture.body);
  const label = target.type === 'note' ? noteTitleOf(target) : titleOf(target);
  return commitChanges(
    [
      { path: target.path, fm: { updated: c.now }, body, from: target },
      { path: capture.path, content: null, from: capture },
    ],
    `merge capture ${captureLabel(capture)} into ${target.type} ${q(label)}`,
    (items) => items.filter((i) => i.path !== capture.path).map((i) => (i.path === target.path ? { ...i, fm: { ...i.fm, updated: c.now }, body } : i)),
  );
}

export function deleteCapture(capture: Item) {
  return commitChanges([{ path: capture.path, content: null, from: capture }], `delete capture ${captureLabel(capture)}`, (items) => items.filter((i) => i.path !== capture.path));
}

// ------------------------------------------------------------------ notes

/** Zettelkasten id of now: YYYYMMDDHHMMSS (local date and time, seconds of the clock). */
export function zettelId(): string {
  const c = clock();
  return `${c.date.replace(/-/g, '')}${c.time.replace(':', '')}${String(new Date().getSeconds()).padStart(2, '0')}`;
}

/**
 * A new note written by Owner in the app (AGENTS.md rule 9: Owner may write
 * any kind, permanent included). Resolves to its path, or null.
 */
export async function createNote(kind: string, title: string, text: string, tags: string[] = []): Promise<string | null> {
  const c = clock();
  const folder = NOTE_FOLDER[kind] ?? 'notes/fleeting';
  const name = noteTitle(title.trim() || firstLine(text) || 'Untitled');
  const path = uniquePath(`${folder}/${name}.md`, pathTaken);
  const fm = {
    type: 'note',
    kind: kind === 'admin' ? 'reference' : kind,
    id: zettelId(),
    created: c.now,
    source: 'app',
    tags: tags.length ? tags : undefined,
  };
  const ok = await createItem(path, fm, text.trim(), `add ${kind} note ${q(name)}`);
  return ok ? path : null;
}

/** Save an edited body; `original` = the text the editor started from. */
export function saveFileBody(item: Item, body: string, original: string) {
  return patchItem(item.path, { updated: clock().now }, `edit ${item.type} ${q(fileTitle(item))}`, body, { fm: item.fm, body: original });
}

const newPicture = () => {
  const c = clock();
  const seconds = String(new Date().getSeconds()).padStart(2, '0');
  return picturePath(c.date, `${c.time}:${seconds}`, Math.random().toString(36).slice(2, 6).padEnd(4, '0'));
};
export const photoLine = (path: string) => `![Photo](/${path})`;

/** A photo at the end of a file, both in one commit. */
export function addPhoto(item: Item, picture: string): Promise<boolean> {
  const now = getState().snap?.items.find((i) => i.path === item.path) ?? item;
  const path = newPicture(), fm = { updated: clock().now };
  const body = `${now.body.trimEnd()}\n\n${photoLine(path)}\n`.trimStart();
  remember(path, picture);
  return commitChanges([{ path, picture }, { path: item.path, fm, body, from: now }], `add a photo to ${item.type} ${q(fileTitle(item))}`,
    (items) => items.map((i) => (i.path === item.path ? { ...i, fm: applyPatch(i.fm, fm), body } : i)));
}

/** A photo for a text that is being written: saved first, then named in the text. */
export async function keepPhoto(item: Item, picture: string): Promise<string | undefined> {
  const path = newPicture();
  remember(path, picture);
  return await commitChanges([{ path, picture }], `photo for ${item.type} ${q(fileTitle(item))}`, (items) => items) ? photoLine(path) : undefined;
}

/** Tick a step of a task, a note or a project, or take the tick back. */
export function tickStep(item: Item, index: number, done: boolean): Promise<boolean> {
  // two quick taps: start from the text as it is now
  const now = getState().snap?.items.find((i) => i.path === item.path) ?? item;
  const body = setStep(now.body, index, done);
  if (body === undefined) return Promise.resolve(false);
  return patchItem(item.path, { updated: clock().now }, `${done ? 'tick' : 'untick'} a step of ${item.type} ${q(fileTitle(item))}`, body, now);
}

/** Accept a suggested link: `- [[Target]]` in the links of the source note. */
export function linkNotes(source: Item, target: Item): Promise<boolean> {
  const body = appendLink(source.body, noteTitleOf(target), words().links);
  if (body === null) return Promise.resolve(true);
  return patchItem(source.path, { updated: clock().now }, `link note ${q(noteTitleOf(source))} to ${q(noteTitleOf(target))}`, body, source);
}

/** Refuse a suggested link: the pair goes to knowledge/refused.json. */
export const refuseLink = (a: Item, b: Item) => refusePair(a.path, b.path, `refuse link ${q(noteTitleOf(a))} ↔ ${q(noteTitleOf(b))}`);

/**
 * A literature note from a paper suggestion; resolves to its path (an
 * existing one when there is). `extra.links` pre-fill its links, `extra.tags`
 * the tags (see literatureLinks, themeTags).
 */
export async function createLiteratureNote(paper: Paper, notes: Item[], extra: { links?: string[]; tags?: string[] } = {}): Promise<string | null> {
  const existing = existingLiterature(notes, paper);
  if (existing) return existing.path;
  const c = clock();
  const name = literatureTitle(paper);
  const path = uniquePath(`notes/literature/${name}.md`, pathTaken);
  const { fm, body } = literatureNote(paper, c.now, zettelId(), words(), extra);
  const ok = await createItem(path, fm, body, `add literature note ${q(name)}`);
  return ok ? path : null;
}

/** Already read, or not for the owner: the paper's DOI (or OpenAlex id) goes to knowledge/refused.json `papers`. */
export function dismissPaper(paper: Paper, reason: 'read' | 'not-for-me'): Promise<boolean> {
  const key = paperKey(paper);
  if (!key) return Promise.resolve(false);
  return refusePaper(key, `${reason === 'read' ? 'paper already read' : 'paper not for me'} ${q(paper.title)}`);
}
