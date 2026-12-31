// POST /api/undo {commit, paths, message}
// Put files back as they were before a commit, in a new commit. Refused (409)
// when a file changed since: undoing must never lose later work.

import { canUndoPath, UNDO_BATCH } from '../../shared/changes';
import type { Change, WriteResponse } from '../../shared/types';
import { conflict } from '../lib/github';
import { appMessage, bad, checkRef, type Ctx, fail, github, json, readJson, refOf } from '../lib/http';
import { invalidateSnapshot } from '../lib/snapshot';

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  try {
    const req = await readJson<{ commit?: unknown; paths?: unknown; message?: unknown; ref?: unknown }>(request);
    checkRef(req, env);
    const { commit, paths } = req;
    if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) throw bad('commit must be a full commit id');
    if (!Array.isArray(paths) || !paths.length || paths.length > UNDO_BATCH) throw bad(`paths must list 1 to ${UNDO_BATCH} files`);
    if (new Set(paths).size !== paths.length) throw bad('a path is listed twice');
    const message = appMessage(req.message);
    const gh = github(env);
    const { parent, files } = await gh.commitFiles(commit);
    if (!parent) throw bad('this commit cannot be undone');

    const changes = await Promise.all(paths.map(async (path): Promise<Change> => {
      if (typeof path !== 'string' || !canUndoPath(path)) throw bad(`cannot undo ${path}`);
      const file = files.find((f) => f.path === path);
      if (!file) throw bad(`${path} is not part of this commit`);
      const sha = file.sha ?? undefined;
      if (file.kind === 'added') return { path, content: null, sha };
      const before = await gh.getFile(path, parent);
      if (!before) throw conflict(`${path} has no earlier version`);
      return { path, content: before.text, sha };
    }));
    const out = await gh.commitChanges(changes, message, refOf(env));
    invalidateSnapshot();
    return json({ commit: out.commit, files: out.files } satisfies WriteResponse);
  } catch (err) {
    return fail(err);
  }
}
