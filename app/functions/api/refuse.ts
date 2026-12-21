// POST /api/refuse {a, b, message} | {paper, message}
// Record a refused link suggestion (a pair of notes) or a paper suggestion
// Owner has read or does not want (its DOI or OpenAlex id) in
// knowledge/refused.json (the one file of the generated knowledge/ folder the
// app may write, AGENTS.md rule 8). The entry is merged into the current file
// on the server, so there is no sha to send: two refusals never conflict. The
// file is created when missing; other keys are kept.

import { isContentPath } from '../../shared/paths';
import { addPair, addPaper, formatRefused, readPairs, readPapers, REFUSED_PATH, type Pair } from '../../shared/refused';
import { HttpError } from '../lib/github';
import { appMessage, bad, checkRef, type Ctx, fail, github, json, readJson, refOf } from '../lib/http';
import { invalidateSnapshot } from '../lib/snapshot';

export interface RefuseResponse {
  commit: string;
  pairs: Pair[];
  papers: string[];
}

const isNotePath = (p: unknown): p is string => typeof p === 'string' && isContentPath(p) && /^(notes|admin|archive)\//.test(p);

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  try {
    const req = await readJson<{ a?: unknown; b?: unknown; paper?: unknown; message?: unknown; ref?: unknown }>(request);
    checkRef(req, env);
    let add: (data: unknown) => { data: Record<string, unknown>; added: boolean };
    if (req.paper !== undefined) {
      const key = req.paper;
      if (typeof key !== 'string' || !key.trim() || key.length > 300 || /[\n\r]/.test(key)) throw bad('paper must be a DOI or an OpenAlex id');
      add = (data) => addPaper(data, key);
    } else {
      const { a, b } = req;
      if (!isNotePath(a) || !isNotePath(b)) throw bad('a and b must be note paths');
      if (a === b) throw bad('a and b must differ');
      add = (data) => addPair(data, a, b);
    }
    const message = appMessage(req.message);
    const gh = github(env);
    const ref = refOf(env);

    for (let attempt = 0; ; attempt++) {
      const cur = await gh.getFile(REFUSED_PATH, ref);
      let data: unknown = null;
      if (cur) {
        try {
          data = JSON.parse(cur.text);
        } catch {
          throw new HttpError(500, 'bad_refused', `${REFUSED_PATH} is not valid JSON; fix it by hand first`);
        }
      }
      const next = add(data);
      const out = { pairs: readPairs(next.data), papers: readPapers(next.data) };
      if (!next.added) return json({ commit: '', ...out } satisfies RefuseResponse);
      try {
        const put = await gh.putFile(REFUSED_PATH, formatRefused(next.data), message, ref, cur?.sha);
        invalidateSnapshot();
        return json({ commit: put.commit, ...out } satisfies RefuseResponse);
      } catch (e) {
        // someone wrote the file in between: merge again, once
        if (e instanceof HttpError && e.status === 409 && attempt === 0) continue;
        throw e;
      }
    }
  } catch (err) {
    return fail(err);
  }
}
