// The few GitHub calls that functions/lib/github.ts makes, answered from memory.

import { fromBase64, fromUtf8, gitBlobSha, toBase64, utf8 } from '../../functions/lib/bytes';
import type { Files, Past } from './vault';

interface Commit { sha: string; message: string; at: Date; files: Files; parent?: Commit }

const answer = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

/** The lines that changed, between the first and the last that differ. */
function patch(before: string, after: string): string {
  const a = before.split('\n'), b = after.split('\n');
  let start = 0, end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return [...a.slice(start, a.length - end).map((l) => `-${l}`), ...b.slice(start, b.length - end).map((l) => `+${l}`)].join('\n');
}

export class MemoryGitHub {
  private commits: Commit[] = [];
  private trees = new Map<string, Files>();
  private made = 0;
  /** photos, by their sha: a file holds `picture:<sha>` */
  private pictures = new Map<string, string>();

  constructor(files: Files, past: Past[]) {
    // from the files of today back to the first one
    const states = [files];
    for (const p of past) states.push(new Map([...states[states.length - 1], ...p.before]));
    this.add('Start of the vault', states[past.length], new Date((past[past.length - 1]?.at.getTime() ?? Date.now()) - 60_000));
    for (let i = past.length - 1; i >= 0; i--) this.add(past[i].message, states[i], past[i].at);
  }

  get head(): Commit { return this.commits[0]; }

  /** As in an archive of the vault: without its photos. */
  files(): Array<{ path: string; data: Uint8Array }> {
    return [...this.head.files].flatMap(([path, text]) => (text === null || path.startsWith('attachments/') ? [] : [{ path, data: utf8(text) }]));
  }

  private id() { return (++this.made).toString(16).padStart(40, '0'); }

  private commit(message: string, files: Files, at: Date): Commit {
    return { sha: this.id(), message, at, files, parent: this.commits[0] };
  }

  private add(message: string, files: Files, at: Date) { this.commits.unshift(this.commit(message, files, at)); }

  private find(sha: string) { return this.commits.find((c) => c.sha === sha) ?? (sha === 'main' ? this.head : undefined); }

  private pending?: Commit;

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const { pathname, searchParams } = new URL(url);
    const path = decodeURIComponent(pathname.replace(/^\/repos\/[^/]+\/[^/]+/, ''));
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const last = path.split('/').pop()!;

    if (init.method === 'POST' && path === '/git/trees') {
      const tree: Files = new Map(this.head.files);
      for (const f of body.tree as Array<{ path: string; content?: string; sha?: string | null }>) tree.set(f.path, f.content ?? (f.sha ? `picture:${f.sha}` : null));
      const sha = this.id();
      this.trees.set(sha, tree);
      return answer({ sha });
    }
    if (init.method === 'POST' && path === '/git/blobs') {
      const sha = this.id();
      this.pictures.set(sha, body.content);
      return answer({ sha });
    }
    if (init.method === 'POST' && path === '/git/commits') {
      this.pending = this.commit(body.message, this.trees.get(body.tree)!, new Date());
      this.trees.clear();
      return answer({ sha: this.pending.sha, committer: { date: this.pending.at.toISOString() } });
    }
    if (init.method === 'PATCH' && this.pending?.sha === body.sha && this.pending?.parent === this.head) {
      this.commits.unshift(this.pending!);
      return answer({});
    }
    if (init.method === 'PATCH') return answer({}, 409);
    if (init.method === 'PUT' && path.startsWith('/contents/')) {
      const file = path.slice('/contents/'.length), text = fromUtf8(fromBase64(body.content));
      const old = this.head.files.get(file) ?? null;
      if ((old === null ? undefined : await gitBlobSha(old)) !== body.sha) return answer({}, body.sha ? 409 : 422);
      this.add(body.message, new Map(this.head.files).set(file, text), new Date());
      return answer({ content: { sha: await gitBlobSha(text) }, commit: { sha: this.head.sha } });
    }
    if (path === '/commits') {
      return answer(Number(searchParams.get('page')) > 1 ? [] : this.commits.map((c) => ({ sha: c.sha, commit: { message: c.message, committer: { date: c.at.toISOString() } } })));
    }
    if (path.startsWith('/git/ref/')) return answer({ object: { sha: this.head.sha } });
    if (path.startsWith('/git/commits/')) return answer({ tree: { sha: 'f'.repeat(40) } });
    if (path.startsWith('/commits/')) {
      const commit = this.find(last);
      if (!commit) return answer({}, 404);
      if (String(new Headers(init.headers).get('Accept')).endsWith('.sha')) return new Response(commit.sha);
      return answer(await this.changed(commit));
    }
    if (path.startsWith('/git/trees/')) return answer({ tree: [...this.head.files].flatMap(([p, text]) => (text === null ? [] : [{ path: p, type: 'blob' }])) });
    if (path.startsWith('/git/blobs/')) {
      for (const { files } of this.commits) for (const text of files.values())
        if (text !== null && await gitBlobSha(text) === last) return answer({ content: toBase64(utf8(text)), encoding: 'base64' });
      return answer({}, 404);
    }
    if (path.startsWith('/contents/')) {
      const file = path.slice('/contents/'.length);
      const text = this.find(searchParams.get('ref') ?? 'main')?.files.get(file);
      if (text === undefined || text === null) return answer({}, 404);
      if (text.startsWith('picture:')) return new Response(fromBase64(this.pictures.get(text.slice(8))!) as BodyInit);
      return answer({ type: 'file', path: file, sha: await gitBlobSha(text), encoding: 'base64', content: toBase64(utf8(text)) });
    }
    return answer({}, 404);
  }

  private async changed(commit: Commit) {
    const old = commit.parent?.files ?? new Map<string, string | null>();
    const files = [];
    for (const [filename, now] of commit.files) {
      const was = old.get(filename) ?? null;
      if (now === was) continue;
      files.push({
        filename,
        status: was === null ? 'added' : now === null ? 'removed' : 'modified',
        sha: now === null ? null : await gitBlobSha(now),
        patch: patch(was ?? '', now ?? ''),
      });
    }
    return { parents: commit.parent ? [{ sha: commit.parent.sha }] : [], files };
  }
}
