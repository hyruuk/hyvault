// POST /api/commit {changes: [{path, content|null} | {path, fm?, body?, sha} | {path, picture}], message}
// Several files in one commit (git data API): e.g. file a capture = create
// the item + delete the capture. A file that changed elsewhere gets both changes.

import { isContentPath, isNewPicture } from '../../shared/paths';
import type { CommitRequest, WriteResponse } from '../../shared/types';
import { appMessage, bad, checkRef, type Ctx, fail, github, json, readJson, refOf } from '../lib/http';
import { invalidateSnapshot } from '../lib/snapshot';

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  try {
    const req = await readJson<CommitRequest>(request);
    checkRef(req, env);
    if (!Array.isArray(req.changes) || req.changes.length === 0) throw bad('changes must be a non-empty list');
    if (req.changes.length > 50) throw bad('at most 50 changes per commit');
    const seen = new Set<string>();
    for (const ch of req.changes) {
      if (ch?.picture !== undefined) {
        if (!isNewPicture(ch.path)) throw bad(`not a place for a photo: ${ch.path}`);
        // a JPEG, of 6 MB at most
        if (typeof ch.picture !== 'string' || ch.picture.length > 8_400_000 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(ch.picture)) throw bad(`${ch.path}: not a photo`);
        if (seen.has(ch.path)) throw bad(`path twice in one commit: ${ch.path}`);
        seen.add(ch.path);
        continue;
      }
      if (!ch || !isContentPath(ch.path)) throw bad(`not a content path: ${ch?.path}`);
      if (seen.has(ch.path)) throw bad(`path twice in one commit: ${ch.path}`);
      seen.add(ch.path);
      const hasContent = ch.content !== undefined;
      const hasPatch = ch.fm !== undefined || ch.body !== undefined;
      if (hasContent === hasPatch) throw bad(`${ch.path}: give either content or a patch`);
      if (hasContent && ch.content !== null && typeof ch.content !== 'string') throw bad(`${ch.path}: content must be a string or null`);
      if (hasPatch && !ch.sha) throw bad(`${ch.path}: a patch needs the sha`);
    }
    const message = appMessage(req.message);
    const out = await github(env).commitChanges(req.changes, message, refOf(env), true);
    invalidateSnapshot();
    return json(out satisfies WriteResponse);
  } catch (err) {
    return fail(err);
  }
}
