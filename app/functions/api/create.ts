// POST /api/create {path, fm, body?, message}
// Create one file; 409 when the path is taken.

import { parseFile, serializeFile } from '../../shared/frontmatter';
import { isContentPath } from '../../shared/paths';
import type { CreateRequest, WriteResponse } from '../../shared/types';
import { appMessage, bad, checkRef, type Ctx, fail, github, json, readJson, refOf } from '../lib/http';
import { invalidateSnapshot } from '../lib/snapshot';

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  try {
    const req = await readJson<CreateRequest>(request);
    checkRef(req, env);
    if (!isContentPath(req.path)) throw bad(`not a content path: ${req.path}`);
    if (typeof req.fm !== 'object' || req.fm === null || Array.isArray(req.fm) || typeof req.fm.type !== 'string') {
      throw bad('fm must be an object with a type');
    }
    const message = appMessage(req.message);
    const text = serializeFile(req.fm, req.body ?? '');
    const put = await github(env).putFile(req.path, text, message, refOf(env));
    invalidateSnapshot();
    const parsed = parseFile(text);
    return json({ commit: put.commit, files: [{ path: req.path, sha: put.sha, fm: parsed.fm, body: parsed.body }] } satisfies WriteResponse, 201);
  } catch (err) {
    return fail(err);
  }
}
