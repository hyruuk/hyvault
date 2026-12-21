// POST /api/write {path, fm?, body?, sha, message}
// Patch one file's frontmatter (null deletes a key) and/or replace its body.
// 409 when the file changed since the client read it.

import { parseFile, patchFile } from '../../shared/frontmatter';
import { isContentPath } from '../../shared/paths';
import type { WriteRequest, WriteResponse } from '../../shared/types';
import { conflict } from '../lib/github';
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

    const cur = await gh.getFile(req.path, ref);
    if (!cur) throw conflict(`${req.path} is gone`);
    if (cur.sha !== req.sha) throw conflict(`${req.path} changed elsewhere`);
    const text = patchFile(cur.text, req.fm ?? {}, req.body);
    const parsed = parseFile(text);
    if (text === cur.text) {
      return json({ commit: '', files: [{ path: req.path, sha: cur.sha, fm: parsed.fm, body: parsed.body }] } satisfies WriteResponse);
    }
    const put = await gh.putFile(req.path, text, message, ref, cur.sha);
    invalidateSnapshot();
    return json({ commit: put.commit, files: [{ path: req.path, sha: put.sha, fm: parsed.fm, body: parsed.body }] } satisfies WriteResponse);
  } catch (err) {
    return fail(err);
  }
}
