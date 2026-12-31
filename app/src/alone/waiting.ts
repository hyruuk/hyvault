// Changes made without a connection. They wait on the phone and are sent in
// order at the next refresh, of the pages or of the widget. Each one keeps the
// text it started from: a file that changed elsewhere meanwhile gets both
// changes (shared/merge.ts), and nothing that someone wrote is dropped.

import { gitBlobSha, toBase64 } from '../../functions/lib/bytes';
import { type GitHub, HttpError, type RepoFile } from '../../functions/lib/github';
import { parseFile, patchFile } from '../../shared/frontmatter';
import { mergeFile, mergeText, movedTo } from '../../shared/merge';
import { isContentPath } from '../../shared/paths';
import type { Change, Merge } from '../../shared/types';
import type { Pictures } from './pictures';

export interface Waited {
  path: string;
  /** what the file becomes, null to remove it */
  text?: string | null;
  /** what it held: nothing for a new file */
  from?: string;
  /** files that already had the same name in other folders */
  others?: string[];
  /** a photo, kept in `Pictures` */
  picture?: true;
}
/** What a commit gives: the files as they are then, where some of them went, what to tell. */
interface Outcome { now: Waited[]; to: Array<[string, string]>; told: Merge[] }
export interface Tried extends Outcome { sha: string; date?: string }
interface Entry {
  id: string;
  message: string;
  changes: Waited[];
  /** Commits that may hold it: their answer was lost. */
  made?: Tried[];
  /** On GitHub already, but not in the copy kept here, which is this commit. `changes` is what GitHub has. */
  sent?: string;
}

interface Went { path: string; sha: string; to: string }

/** Another page added to the change while it was leaving. */
class Joined extends Error {}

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
  saved(changes: Waited[], copy: string) {
    const again = new Set(changes.map((c) => c.path));
    const list = this.list().map((e) => (e.sent === undefined ? e : { ...e, changes: e.changes.filter((c) => !again.has(c.path)) }));
    this.save([...list.filter((e) => e.changes.length), { id: crypto.randomUUID(), message: '', changes: changes.map(({ path, text }) => ({ path, text })), sent: copy }]);
  }

  /** What GitHub has and the copy kept here does not. */
  saves(): string[] { return this.list().filter((e) => e.sent !== undefined).map((e) => e.id); }

  /** This commit is the copy now, and was asked after these were sent. */
  reached(sha: string, saves: string[]) {
    const list = this.list(), rest = list.filter((e) => e.sent === undefined || e.sent === sha || !saves.includes(e.id));
    if (rest.length < list.length) this.save(rest);
  }

  /** A change to one of these files still waits: what follows waits behind it. */
  holds(paths: string[]): boolean {
    return this.list().some((e) => e.sent === undefined && e.changes.some((c) => paths.includes(c.path)));
  }

  /** A page may still show this text, and start a change from it. */
  private remember(...texts: string[]) {
    if (texts.length) this.write(`${this.key}:left`, [...this.read<string>(`${this.key}:left`), ...texts].slice(-20));
  }

  /** Where a file is now, for a page that still shows it, with this text, under its old name. */
  went(path: string, sha: string | undefined): string {
    return this.read<Went>(`${this.key}:went`).findLast((w) => w.path === path && w.sha === sha)?.to ?? path;
  }

  add(message: string, changes: Waited[], made?: Tried) {
    const list = this.list(), [change] = changes;
    // Ten steps ticked in a note are one change. Not once it may have left: GitHub could already hold a part of it.
    const same = changes.length === 1 && typeof change.text === 'string' && !made
      ? list.findLast((e) => e.changes.some((c) => c.path === change.path)) : undefined;
    if (same && !same.made && same.sent === undefined && same.changes.length === 1 && typeof same.changes[0].text === 'string') {
      this.remember(same.changes[0].text);
      same.changes[0].text = change.text;
      if (!same.message.includes(message.replace(/^app: /, '')) && same.message.length < 200) same.message += `, ${message.replace(/^app: /, '')}`;
    } else list.push({ id: crypto.randomUUID(), message, changes, ...(made ? { made: [made] } : {}) });
    this.save(list);
  }

  /** A file with the changes that wait, on top of what GitHub last gave. */
  over(path: string, text: string | undefined): string | undefined {
    for (const { changes, sent } of this.list()) {
      const c = changes.find((c) => c.path === path);
      if (!c || c.picture) continue;
      if (sent !== undefined) text = c.text ?? undefined;
      else if (c.text === null) text = text === c.from ? undefined : text;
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

  /** Changes that met another one, told once. */
  told(): Merge[] {
    const list = this.read<Merge>(`${this.key}:told`);
    this.write(`${this.key}:told`, []);
    return [...new Map(list.map((m) => [m.path, m])).values()];
  }

  /**
   * Send what waits, in order. Stops when GitHub is not reached. A change that
   * GitHub refuses stays, with those that follow it in the same files; the
   * others go. `copy`: the commit kept here. True when something left.
   */
  async send(gh: GitHub, ref: string, copy = ''): Promise<boolean> {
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
        await this.leave(id, gh, ref, copy);
        sent = true;
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        this.stuck ??= err;
        paths.forEach((p) => held.add(p));
      }
    }
    return sent;
  }

  private async leave(id: string, gh: GitHub, ref: string, copy: string): Promise<void> {
    for (let attempt = 0; ;) {
      const entry = this.list().find((e) => e.id === id);
      if (!entry) return;
      // The pages and the widget both write here: what was read may have been replaced since.
      const whole = () => JSON.stringify(this.list().find((e) => e.id === id)?.changes) === JSON.stringify(entry.changes);
      const landed = entry.made && await this.landed(entry.made, gh, ref);
      if (landed) return this.done(entry, landed, copy);
      const { changes, ...out } = await this.plan(entry, gh, ref);
      if (!changes.length) {
        if (!whole()) continue;
        return this.done(entry, out, copy);
      }
      try {
        await gh.commitChanges(changes, entry.message, ref, false, ({ sha, date }) => {
          if (!whole()) throw new Joined();
          // From here on nothing is added to this change: GitHub may hold it, whatever answer comes.
          this.save(this.list().map((e) => (e.id === id ? { ...e, made: [...(e.made ?? []), { sha, date, ...out }] } : e)));
        });
        return this.done(entry, out, copy);
      } catch (err) {
        if (err instanceof Joined) continue;
        if (err instanceof HttpError && err.status === 409 && attempt++ < 2) continue; // the vault moved meanwhile
        throw err;
      }
    }
  }

  /** The commit that GitHub took although its answer was lost, if it did. */
  private async landed(made: Tried[], gh: GitHub, ref: string): Promise<Tried | undefined> {
    const oldest = made.map((m) => m.date ?? '').sort()[0];
    for (let page = 1; page <= 10; page++) {
      const { commits, more } = await gh.listCommits(ref, page);
      const found = made.find((m) => commits.some((c) => c.sha === m.sha));
      if (found || !more || commits[commits.length - 1].date < oldest) return found;
    }
    return undefined;
  }

  /** What to write so that GitHub also has this change. */
  private async plan(entry: Entry, gh: GitHub, ref: string): Promise<{ changes: Change[] } & Outcome> {
    const changes: Change[] = [], out: Outcome = { now: [], to: [], told: [] };
    for (const c of entry.changes) {
      if (c.picture) {
        const bytes = await this.pictures.get(c.path);
        if (bytes) changes.push({ path: c.path, picture: toBase64(bytes) });
        continue;
      }
      const cur = await gh.getFile(c.path, ref);
      if (c.text === null) {
        // Changed elsewhere since: it stays.
        const stays = cur && cur.text !== c.from;
        if (cur && !stays) changes.push({ path: c.path, content: null, sha: cur.sha });
        out.now.push({ path: c.path, text: stays ? cur.text : null });
        continue;
      }
      let there = cur, text = c.text!, how: Omit<Merge, 'path'> = { both: false };
      if (c.from !== undefined) {
        there ??= await this.moved(c, gh, ref);
        if (there) ({ text, ...how } = mergeFile(c.from, text, there.text));
      } else if (cur && c.path.startsWith('journal/')) {
        // The page of that day was started on both sides: it is one page.
        if (cur.text !== text) text = patchFile(cur.text, {}, mergeText('', parseFile(text).body, parseFile(cur.text).body).text);
      } else if (cur && cur.text !== text) {
        there = await this.free(c, gh, ref);
        out.now.push({ path: c.path, text: cur.text });
      }
      const path = there?.path ?? c.path;
      if (path !== c.path) {
        out.to.push([c.path, path]);
        if (c.from !== undefined) out.now.push({ path: c.path, text: null });
      }
      if (how.both || how.lost) out.told.push({ path, ...how });
      if (text !== there?.text) changes.push({ path, content: text, ...(there?.sha ? { sha: there.sha } : {}) });
      out.now.push({ path, text });
    }
    return { changes, ...out };
  }

  /** GitHub has it. Shown from here until a newer copy does. */
  private async done(entry: Entry, { now, to, told }: Outcome, copy: string): Promise<void> {
    for (const c of entry.changes) if (c.picture) await this.pictures.sent(c.path).catch(() => undefined);
    const moved = new Map(to), went: Went[] = [];
    for (const c of entry.changes) if (typeof c.text === 'string' && moved.has(c.path)) went.push({ path: c.path, sha: await gitBlobSha(c.text), to: moved.get(c.path)! });
    if (went.length) this.write(`${this.key}:went`, [...this.read<Went>(`${this.key}:went`), ...went].slice(-20));
    this.save(this.list().flatMap((e): Entry[] => {
      if (e.id === entry.id) return copy && now.length ? [{ id: e.id, message: '', changes: now, sent: copy }] : [];
      // What follows goes where these files are now.
      return [e.sent === undefined ? { ...e, changes: e.changes.map((c) => ({ ...c, path: moved.get(c.path) ?? c.path })) } : e];
    }));
    if (told.length) this.write(`${this.key}:told`, [...this.read<Merge>(`${this.key}:told`), ...told]);
    this.remember(...entry.changes.flatMap((c) => (typeof c.text === 'string' && !now.some((n) => n.text === c.text) ? [c.text] : [])));
  }

  /** The first free name for a new file, or the one where it is already. */
  private async free({ path, text }: Waited, gh: GitHub, ref: string): Promise<RepoFile> {
    for (let n = 2; n < 10; n++) {
      const next = path.replace(/[.]md$/, `-${n}.md`), cur = await gh.getFile(next, ref);
      if (!cur) return { path: next, text: '', sha: '' };
      if (cur.text === text) return cur;
    }
    throw new HttpError(422, 'name_taken', `${name(path)} exists already`);
  }

  /** A file filed in another folder meanwhile keeps its name. */
  private async moved({ path, from, others }: Waited, gh: GitHub, ref: string): Promise<RepoFile | null> {
    const was = { path, fm: parseFile(from!).fm }, found: RepoFile[] = [];
    for (const p of (await gh.paths(ref)).filter((p) => isContentPath(p) && name(p) === name(path)).slice(0, 9)) {
      const file = await gh.getFile(p, ref);
      if (file && movedTo(was, { path: p, fm: parseFile(file.text).fm }, others)) found.push(file);
    }
    return found.length === 1 ? found[0] : null;
  }
}
