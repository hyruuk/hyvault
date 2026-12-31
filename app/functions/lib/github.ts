// GitHub REST client for the vault repo: tarball, contents API, git data API.

import { signalForDay, type AgentSignal } from './signal';
import { fromBase64, fromUtf8, gitBlobSha, toBase64, utf8 } from './bytes';
import { parseFile, patchFile } from '../../shared/frontmatter';
import type { ChangedFile } from '../../shared/changes';
import { isContentPath } from '../../shared/paths';
import type { Change, FileResult } from '../../shared/types';

export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const conflict = (message: string) => new HttpError(409, 'conflict', message);

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export interface RepoFile {
  path: string;
  sha: string;
  text: string;
}

export class GitHub {
  private fetchFn: FetchFn;

  constructor(
    private token: string,
    public repo: string,
    fetchFn?: FetchFn,
    private agent?: AgentSignal,
  ) {
    // never store the global fetch unbound: Workers throw "Illegal invocation"
    this.fetchFn = fetchFn ?? ((i, init) => fetch(i, init));
  }

  async request(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<Response> {
    const url = path.startsWith('https://') ? path : `https://api.github.com${path}`;
    const headers: Record<string, string> = {
      Accept: accept,
      Authorization: `Bearer ${this.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'vault-app',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return this.fetchFn(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.request(method, path, body);
    if (!res.ok) throw await this.error(res, `${method} ${path}`);
    return (await res.json()) as T;
  }

  private async error(res: Response, what: string): Promise<HttpError> {
    let detail = '';
    try {
      detail = ((await res.json()) as { message?: string }).message ?? '';
    } catch {
      /* not JSON */
    }
    const status = res.status === 401 || res.status === 403 ? 502 : res.status;
    return new HttpError(status, `github_${res.status}`, `GitHub ${res.status} on ${what}${detail ? `: ${detail}` : ''}`);
  }

  /** Commit sha a ref points to. */
  async resolveRef(ref: string): Promise<string> {
    const res = await this.request('GET', `/repos/${this.repo}/commits/${encodeURIComponent(ref)}`, undefined, 'application/vnd.github.sha');
    if (!res.ok) throw await this.error(res, `resolve ${ref}`);
    return (await res.text()).trim();
  }

  /** One page of a branch's history, newest first. */
  async listCommits(ref: string, page: number): Promise<{ commits: Array<{ sha: string; message: string; date: string }>; more: boolean }> {
    const per = 100;
    const list = await this.json<Array<{ sha: string; commit: { message: string; committer: { date: string } } }>>(
      'GET', `/repos/${this.repo}/commits?sha=${encodeURIComponent(ref)}&per_page=${per}&page=${page}`);
    return { commits: list.map((c) => ({ sha: c.sha, message: c.commit.message, date: c.commit.committer.date })), more: list.length === per };
  }

  /** The content files a commit touched. `parent` is null for a merge or the first commit. A rename is a removal and an addition. */
  async commitFiles(sha: string): Promise<{ parent: string | null; files: ChangedFile[] }> {
    type Raw = { filename: string; previous_filename?: string; status: string; sha: string | null; patch?: string };
    const c = await this.json<{ parents: Array<{ sha: string }>; files?: Raw[] }>('GET', `/repos/${this.repo}/commits/${sha}`);
    const files = (c.files ?? []).flatMap((f): ChangedFile[] => {
      const diff = f.patch?.slice(0, 6000);
      if (f.status === 'removed') return [{ path: f.filename, kind: 'removed', sha: null, diff }];
      if (f.status === 'renamed' && f.previous_filename)
        return [{ path: f.previous_filename, kind: 'removed', sha: null }, { path: f.filename, kind: 'added', sha: f.sha, diff }];
      return [{ path: f.filename, kind: f.status === 'added' || f.status === 'copied' ? 'added' : 'edited', sha: f.sha, diff }];
    });
    return { parent: c.parents.length === 1 ? c.parents[0].sha : null, files: files.filter((f) => isContentPath(f.path)) };
  }

  /** Follow GitHub's signed archive redirect once, without the API credentials. */
  async archive(sha: string): Promise<ReadableStream<Uint8Array>> {
    try {
      let res = await this.request('GET', `/repos/${this.repo}/tarball/${encodeURIComponent(sha)}`);
      if (res.status === 302) {
        const url = new URL(res.headers.get('Location') ?? '');
        if (url.origin !== 'https://codeload.github.com' || url.username || url.password) throw new Error();
        res = await this.fetchFn(url.href, { redirect: 'manual', headers: { 'User-Agent': 'vault-app' } });
      }
      if (res.status !== 200 || !res.body) throw new Error();
      return res.body;
    } catch {
      // A fetch error can contain the signed URL. Never return it to a client.
      throw new HttpError(502, 'archive_unavailable', 'Could not download the vault archive.');
    }
  }

  async tarball(sha: string): Promise<Uint8Array> {
    return new Uint8Array(await new Response(await this.archive(sha)).arrayBuffer());
  }

  /** A file at a ref, or null when it does not exist. */
  async getFile(path: string, ref: string): Promise<RepoFile | null> {
    const res = await this.request('GET', `/repos/${this.repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw await this.error(res, `read ${path}`);
    const j = (await res.json()) as { type: string; sha: string; content?: string; encoding?: string };
    if (j.type !== 'file') throw new HttpError(400, 'not_a_file', `${path} is not a file`);
    let bytes: Uint8Array;
    if (j.encoding === 'base64' && j.content !== undefined) bytes = fromBase64(j.content);
    else {
      // files over 1 MB: the contents API leaves `content` empty
      const blob = await this.json<{ content: string }>('GET', `/repos/${this.repo}/git/blobs/${j.sha}`);
      bytes = fromBase64(blob.content);
    }
    return { path, sha: j.sha, text: fromUtf8(bytes) };
  }

  /** Create (no sha) or update (sha = current blob) a file in one commit. */
  async putFile(path: string, text: string, message: string, branch: string, sha?: string): Promise<{ commit: string; sha: string }> {
    // A single atomic Git update prevents alerts for failed or conflicting writes.
    if (this.agent) {
      const out = await this.commitChanges([{ path, content: text, sha }], message, branch);
      return { commit: out.commit, sha: out.files[0].sha! };
    }
    const res = await this.request('PUT', `/repos/${this.repo}/contents/${encodePath(path)}`, {
      message,
      content: toBase64(utf8(text)),
      branch,
      ...(sha ? { sha } : {}),
    });
    // 409: sha does not match; 422: file exists and no sha was given
    if (res.status === 409 || res.status === 422) throw conflict(sha ? `${path} changed elsewhere` : `${path} already exists`);
    if (!res.ok) throw await this.error(res, `write ${path}`);
    const j = (await res.json()) as { content: { sha: string }; commit: { sha: string } };
    return { commit: j.commit.sha, sha: j.content.sha };
  }

  /**
   * Several changes in one commit through the git data API. Expected shas are
   * checked against the branch head; a moved head is retried once.
   */
  async commitChanges(changes: Change[], message: string, branch: string): Promise<{ commit: string; files: FileResult[] }> {
    for (let attempt = 0; ; attempt++) {
      const ref = await this.json<{ object: { sha: string } }>('GET', `/repos/${this.repo}/git/ref/heads/${encodeURIComponent(branch)}`);
      const head = ref.object.sha;
      const base = await this.json<{ tree: { sha: string } }>('GET', `/repos/${this.repo}/git/commits/${head}`);

      const tree: Array<{ path: string; mode: '100644'; type: 'blob'; content?: string; sha?: null }> = [];
      const files: FileResult[] = [];
      for (const ch of changes) {
        const cur = await this.getFile(ch.path, head);
        if (ch.sha !== undefined && cur?.sha !== ch.sha) throw conflict(`${ch.path} changed elsewhere`);
        if (ch.content === null) {
          if (!cur) throw conflict(`${ch.path} is already gone`);
          tree.push({ path: ch.path, mode: '100644', type: 'blob', sha: null });
          files.push({ path: ch.path, sha: null });
          continue;
        }
        let text: string;
        if (ch.content !== undefined) {
          if (ch.sha === undefined && cur) throw conflict(`${ch.path} already exists`);
          text = ch.content;
        } else {
          if (!cur) throw conflict(`${ch.path} is gone`);
          text = patchFile(cur.text, ch.fm ?? {}, ch.body);
        }
        tree.push({ path: ch.path, mode: '100644', type: 'blob', content: text });
        const { fm, body } = parseFile(text);
        files.push({ path: ch.path, sha: await gitBlobSha(text), fm, body });
      }

      if (this.agent) {
        const signal = signalForDay(this.agent);
        if (!changes.some(ch => ch.path === signal.path)) {
          const previous = await this.getFile(signal.path, head);
          tree.push({ path: signal.path, mode: '100644', type: 'blob', content: signal.content(previous?.text, head) });
        }
      }
      const newTree = await this.json<{ sha: string }>('POST', `/repos/${this.repo}/git/trees`, { base_tree: base.tree.sha, tree });
      const commit = await this.json<{ sha: string }>('POST', `/repos/${this.repo}/git/commits`, { message, tree: newTree.sha, parents: [head] });
      const res = await this.request('PATCH', `/repos/${this.repo}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false });
      if (res.ok) return { commit: commit.sha, files };
      if ((res.status === 422 || res.status === 409) && attempt === 0) continue; // head moved: re-check and retry
      if (res.status === 422 || res.status === 409) throw conflict('the branch moved during the commit');
      throw await this.error(res, 'update ref');
    }
  }
}
