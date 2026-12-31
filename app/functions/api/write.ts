// POST /api/write {path, fm?, body?, sha, message}
// Patch one file: only the given frontmatter keys (null deletes a key) and,
// when given, the body. `sha` is the file the change was made from: when it
// changed elsewhere since, both changes are put together. 409 when it is gone.

import { parseFile } from '../../shared/frontmatter';
import { isContentPath } from '../../shared/paths';
import type { WriteRequest, WriteResponse } from '../../shared/types';
import { conflict, HttpError, prepare } from '../lib/github';
import { appMessage, bad, checkRef, type Ctx, fail, github, json, readJson, refOf } from '../lib/http';
import { invalidateSnapshot } from '../lib/snapshot';

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  try {
    const req = await readJson<WriteRequest>(request);
    checkRef(req, env);
    if (!isContentPath(req.path)) throw bad(`not a content path: ${req.path}`);
    if (typeof req.sha !== 'string' || !req.sha) throw bad('sha is required');
    if (req.fm !== undefined && (typeof req.fm !== 'object' || req.fm === null || Array.isArray(req.fm))) throw bad('fm must be an object');
    if (req.body !== undefined && typeof req.body !== 'string') throw bad('body must be a string');
    const message = appMessage(req.message);
    const gh = github(env);
    const ref = refOf(env);

    for (let attempt = 0; ; attempt++) {
      const cur = await gh.getFile(req.path, ref);
      if (!cur) throw conflict(`${req.path} is gone`);
      const { texts: [{ text }], files, merged } = await prepare([{ path: req.path, sha: req.sha, fm: req.fm ?? {}, body: req.body }], async () => cur, (sha) => gh.blob(sha));
      const told = merged.length ? { merged } : {};
      if (text === cur.text) {
        const { fm, body } = parseFile(cur.text);
        return json({ commit: '', files: [{ path: req.path, sha: cur.sha, fm, body }], ...told } satisfies WriteResponse);
      }
      try {
        const put = await gh.putFile(req.path, text!, message, ref, cur.sha);
        invalidateSnapshot();
        return json({ commit: put.commit, files: [{ ...files[0], sha: put.sha }], ...told } satisfies WriteResponse);
      } catch (err) {
        // someone wrote the file in between: put both together, once
        if (err instanceof HttpError && err.status === 409 && attempt === 0) continue;
        throw err;
      }
    }
  } catch (err) {
    return fail(err);
  }
}
