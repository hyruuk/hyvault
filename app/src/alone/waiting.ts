// Captures and messages written without a connection. They wait on the phone and are sent
// at the next refresh, of the pages or of the widget. Only those: a new
// file can always be added later, an edit could undo someone else's.

import { gitBlobSha } from '../../functions/lib/bytes';
import type { GitHub } from '../../functions/lib/github';
import { HttpError } from '../../functions/lib/github';
import { parseFile } from '../../shared/frontmatter';
import { guessType } from '../../shared/paths';
import type { Item } from '../../shared/types';

interface Capture { path: string; text: string; message: string }

export class Waiting {
  constructor(private repo: string) {}

  private get key() { return `hyvault.waiting:${this.repo}`; }

  list(): Capture[] {
    try { return JSON.parse(localStorage.getItem(this.key) ?? '[]') as Capture[]; } catch { return []; }
  }

  private save(list: Capture[]) {
    if (list.length) localStorage.setItem(this.key, JSON.stringify(list));
    else localStorage.removeItem(this.key);
  }

  add(capture: Capture) { this.save([...this.list(), capture]); }

  /** Send them in order, and stop at the first that does not leave. The widget's page may do the same meanwhile. */
  async send(gh: GitHub, ref: string): Promise<void> {
    for (const { path, text, message } of this.list()) {
      for (let n = 1; ; n++) {
        const to = n === 1 ? path : path.replace(/[.]md$/, `-${n}.md`);
        try {
          await gh.putFile(to, text, message, ref);
        } catch (err) {
          if (!(err instanceof HttpError) || err.status !== 409) throw err;
          // Sent before, but the answer was lost. Otherwise the name is taken by something else.
          const there = await gh.getFile(to, ref);
          if (!there) throw err; // the branch was moving: next time
          if (there.text !== text) { if (n < 9) continue; throw err; }
        }
        break;
      }
      this.save(this.list().filter((c) => c.path !== path || c.text !== text));
    }
  }

  async items(): Promise<Item[]> {
    return Promise.all(this.list().map(async ({ path, text }) => ({ path, type: guessType(path), ...parseFile(text), sha: await gitBlobSha(text) })));
  }
}
