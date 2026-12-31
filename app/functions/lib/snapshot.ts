// Build the snapshot: every content item of the repo at one commit.

import { parse as parseYaml } from 'yaml';
import { parseFile } from '../../shared/frontmatter';
import { guessType, isContentPath, isKnowledgePath } from '../../shared/paths';
import type { Item, Snapshot } from '../../shared/types';
import { fromUtf8, gitBlobSha } from './bytes';
import type { GitHub } from './github';
import { gunzip, parseTar, stripTop } from './tar';

export async function snapshotFromTarball(gz: Uint8Array, meta: { repo: string; ref: string; sha: string }): Promise<Snapshot> {
  const { entries, global } = parseTar(await gunzip(gz));
  const files = entries.filter((e) => e.kind === '0').map((e) => ({ path: stripTop(e.path), data: e.data }));
  return snapshotFromFiles(files, { ...meta, sha: global.comment && /^[0-9a-f]{40}$/.test(global.comment) ? global.comment : meta.sha });
}

export async function snapshotFromFiles(files: Array<{ path: string; data: Uint8Array }>, meta: { repo: string; ref: string; sha: string }): Promise<Snapshot> {
  const items: Item[] = [];
  const knowledge: Record<string, unknown> = {};
  let config: Record<string, unknown> = {};

  for (const { path, data } of files) {
    if (isContentPath(path)) {
      const text = fromUtf8(data);
      const { fm, body, error } = parseFile(text);
      const type = typeof fm.type === 'string' ? fm.type : guessType(path);
      const item: Item = { path, type, fm, body, sha: await gitBlobSha(data) };
      if (error) item.error = error;
      items.push(item);
    } else if (isKnowledgePath(path)) {
      try {
        knowledge[path.slice('knowledge/'.length, -'.json'.length)] = JSON.parse(fromUtf8(data));
      } catch {
        /* a broken generated file is skipped, not fatal */
      }
    } else if (path === 'config.yaml') {
      try {
        config = (parseYaml(fromUtf8(data)) as Record<string, unknown>) ?? {};
      } catch {
        config = {};
      }
    }
  }
  items.sort((a, b) => a.path.localeCompare(b.path));
  return {
    repo: meta.repo,
    ref: meta.ref,
    sha: meta.sha,
    fetchedAt: new Date().toISOString(),
    items,
    knowledge,
    config,
  };
}

// In-memory cache, per isolate. Keyed by repo+ref; a second level keyed by
// commit sha makes `?fresh=1` cheap when nothing changed.
const TTL_MS = 30_000;
let cached: { key: string; at: number; snap: Snapshot } | null = null;

export function invalidateSnapshot() {
  if (cached) cached.at = 0;
}

export async function getSnapshot(gh: GitHub, ref: string, fresh: boolean, now = Date.now()): Promise<Snapshot> {
  const key = `${gh.repo}@${ref}`;
  if (!fresh && cached && cached.key === key && now - cached.at < TTL_MS) return cached.snap;
  const sha = await gh.resolveRef(ref);
  if (cached && cached.key === key && cached.snap.sha === sha) {
    cached.at = now;
    return cached.snap;
  }
  const snap = await snapshotFromTarball(await gh.tarball(sha), { repo: gh.repo, ref, sha });
  cached = { key, at: now, snap };
  return snap;
}
