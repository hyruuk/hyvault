// Changes made without a connection. They wait on the phone and are sent in
// order at the next refresh, of the pages or of the widget. Each one keeps the
// text it started from: a file that changed elsewhere meanwhile gets both
// changes (shared/merge.ts), and nothing that someone wrote is dropped.

import { gitBlobSha, toBase64 } from '../../functions/lib/bytes';
import { type GitHub, HttpError, type RepoFile } from '../../functions/lib/github';
import { mergeFile } from '../../shared/merge';
import { isContentPath } from '../../shared/paths';
import type { Change } from '../../shared/types';
import type { Pictures } from './pictures';

export interface Waited {
  path: string;
  /** what the file becomes, null to remove it */
  text?: string | null;
  /** what it held: nothing for a new file */
  from?: string;
  /** a photo, kept in `Pictures` */
  picture?: true;
}
interface Entry {
  id: string;
  message: string;
  changes: Waited[];
  /** perhaps sent already: the answer may have been lost */
  tried?: true;
  /** On GitHub already, but not in the copy kept here, which is this commit. */
  sent?: string;
}

const name = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export class Waiting {
  /** Why GitHub refused a change, the last time. */
  stuck?: HttpError;

  constructor(private repo: string, private pictures: Pictures) {}

  private get key() { return `hyvault.waiting:${this.repo}`; }

  private read<T>(key: string): T[] {
    try { return JSON.parse(localStorage.getItem(key) ?? '[]') as T[]; } catch { return []; }
  }

  private write(key: string, list: unknown[]) {
    if (list.length) localStorage.setItem(key, JSON.stringify(list));
    else localStorage.removeItem(key);
  }

  list(): Entry[] {
    // hyvault 1.0.0 only kept new files, one by one
    return this.read<Entry | { path: string; text: string; message: string }>(this.key)
      .map((e) => ('changes' in e ? e : { id: `${e.path}\n${e.text}`, message: e.message, changes: [{ path: e.path, text: e.text }] }));
  }

  private save(list: Entry[]) { this.write(this.key, list); }

  /** How many changes are nowhere else. */
  get left() { return this.list().filter((e) => e.sent === undefined).length; }

  /** Shown until a newer copy has it: the app may be closed before. */
  saved(message: string, changes: Waited[], copy: string) {
    this.save([...this.list(), { id: crypto.randomUUID(), message, changes, sent: copy }]);
  }

  /** GitHub gave this commit. */
  reached(sha: string) {
    const list = this.list(), rest = list.filter((e) => e.sent === undefined || e.sent === sha);
    if (rest.length < list.length) this.save(rest);
  }

  add(message: string, changes: Waited[], tried = false) {
    const list = this.list(), [change] = changes;
    // Ten steps ticked in a note are one change. Not once it may have left: GitHub could already hold a part of it.
    const same = changes.length === 1 && typeof change.text === 'string' && !tried
      ? list.findLast((e) => e.changes.some((c) => c.path === change.path)) : undefined;
    if (same && !same.tried && same.sent === undefined && same.changes.length === 1 && typeof same.changes[0].text === 'string') {
      same.changes[0].text = change.text;
      if (!same.message.includes(message.replace(/^app: /, '')) && same.message.length < 200) same.message += `, ${message.replace(/^app: /, '')}`;
    } else list.push({ id: crypto.randomUUID(), message, changes, ...(tried ? { tried } : {}) });
    this.save(list);
  }

  /** A file with the changes that wait, on top of what GitHub last gave. */
  over(path: string, text: string | undefined): string | undefined {
    for (const { changes } of this.list()) {
      const c = changes.find((c) => c.path === path);
      if (!c || c.picture) continue;
      if (c.text === null) text = text === c.from ? undefined : text;
      else if (text === undefined) text = c.text;
      else if (c.from !== undefined) text = mergeFile(c.from, c.text!, text).text;
    }
    return text;
  }

  paths(): string[] { return [...new Set(this.list().flatMap((e) => e.changes.filter((c) => !c.picture).map((c) => c.path)))]; }

  /** A text that only this phone had: a page can still start a change from it. */
  async known(sha: string): Promise<string | undefined> {
    const texts = [...this.list().flatMap((e) => e.changes.flatMap((c) => [c.text, c.from])), ...this.read<string>(`${this.key}:left`)];
    for (const text of texts) if (typeof text === 'string' && await gitBlobSha(text) === sha) return text;
    return undefined;
  }

  /** Files where two versions of a passage were kept, told once. */
  both(): string[] {
    const list = this.read<string>(`${this.key}:both`);
    this.write(`${this.key}:both`, []);
    return [...new Set(list)];
  }

  /**
   * Send what waits, in order. Stops when GitHub is not reached. A change that
   * GitHub refuses stays, with those that follow it in the same files; the
   * others go. True when something left.
   */
  async send(gh: GitHub, ref: string): Promise<boolean> {
    let sent = false;
    const held = new Set<string>();
    this.stuck = undefined;
    for (const { id, sent: gone } of this.list()) {
      if (gone !== undefined) continue;
      const entry = this.list().find((e) => e.id === id);
      if (!entry) continue;
      const paths = entry.changes.map((c) => c.path);
      if (paths.some((p) => held.has(p))) { paths.forEach((p) => held.add(p)); continue; }
      try {
        await this.leave(entry, gh, ref);
        sent = true;
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        this.stuck ??= err;
        paths.forEach((p) => held.add(p));
      }
    }
    return sent;
  }

  private async leave(entry: Entry, gh: GitHub, ref: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const changes: Change[] = [], elsewhere = new Map<string, string>(), both: string[] = [], left: string[] = [];
      for (const c of entry.changes) {
        if (c.picture) {
          if (entry.tried && (await gh.paths(ref)).includes(c.path)) continue;
          const bytes = await this.pictures.get(c.path);
          if (bytes) changes.push({ path: c.path, picture: toBase64(bytes) });
          continue;
        }
        const cur = await gh.getFile(c.path, ref);
        if (c.text === null) {
          // Changed elsewhere since: it stays.
          if (cur && cur.text === c.from) changes.push({ path: c.path, content: null, sha: cur.sha });
        } else if (c.from === undefined) {
          const path = await this.free(c, cur, gh, ref);
          if (path === undefined) continue;
          if (path !== c.path) elsewhere.set(c.path, path);
          changes.push({ path, content: c.text });
        } else {
          const there = cur ?? await this.moved(c.path, gh, ref);
          if (!there) { changes.push({ path: c.path, content: c.text }); continue; }
          if (there.path !== c.path) elsewhere.set(c.path, there.path);
          const together = mergeFile(c.from, c.text!, there.text);
          if (together.both) both.push(there.path);
          if (together.text !== c.text) left.push(c.text!);
          if (together.text !== there.text) changes.push({ path: there.path, content: together.text, sha: there.sha });
        }
      }
      try {
        if (changes.length) {
          this.save(this.list().map((e) => (e.id === entry.id ? { ...e, tried: true } : e)));
          await gh.commitChanges(changes, entry.message, ref);
        }
      } catch (err) {
        if (err instanceof HttpError && err.status === 409 && attempt < 2) continue; // the vault moved meanwhile
        throw err;
      }
      for (const c of entry.changes) if (c.picture) await this.pictures.sent(c.path);
      // What follows goes where these files are now.
      this.save(this.list().filter((e) => e.id !== entry.id)
        .map((e) => ({ ...e, changes: e.changes.map((c) => ({ ...c, path: elsewhere.get(c.path) ?? c.path })) })));
      if (both.length) this.write(`${this.key}:both`, [...this.read<string>(`${this.key}:both`), ...both]);
      if (left.length) this.write(`${this.key}:left`, [...this.read<string>(`${this.key}:left`), ...left].slice(-10));
      return;
    }
  }

  /** Where to put a new file: its name may be taken. Nothing when it is there already. */
  private async free({ path, text }: Waited, cur: RepoFile | null, gh: GitHub, ref: string): Promise<string | undefined> {
    for (let n = 2; ; n++) {
      if (!cur) return path;
      if (cur.text === text) return undefined;
      if (n > 9) throw new HttpError(422, 'name_taken', `${name(path)} exists already`);
      const next = path.replace(/(?:-\d)?[.]md$/, `-${n}.md`);
      cur = await gh.getFile(next, ref);
      path = next;
    }
  }

  /** A file filed in another folder meanwhile keeps its name. */
  private async moved(path: string, gh: GitHub, ref: string): Promise<RepoFile | null> {
    const found = (await gh.paths(ref)).filter((p) => isContentPath(p) && name(p) === name(path));
    return found.length === 1 ? gh.getFile(found[0], ref) : null;
  }
}
