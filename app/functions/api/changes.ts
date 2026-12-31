// GET /api/changes?by=<role>[&page=n]: recent commits of one author.
// GET /api/changes?commit=<sha>: the content files one commit touched.

import { type ChangeSummary, commitText } from '../../shared/changes';
import { bad, type Ctx, fail, github, json, refOf } from '../lib/http';

export interface ChangesPage {
  changes: ChangeSummary[];
  /** the next page to ask for, null at the start of the history */
  next: number | null;
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  try {
    const q = new URL(request.url).searchParams;
    const commit = q.get('commit');
    if (commit !== null) {
      if (!/^[0-9a-f]{40}$/.test(commit)) throw bad('commit must be a full commit id');
      return json({ files: (await github(env).commitFiles(commit)).files });
    }
    const by = q.get('by') ?? '';
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(by)) throw bad('by must be a role identifier');
    const page = Number(q.get('page') ?? '1');
    if (!Number.isInteger(page) || page < 1 || page > 100) throw bad('page must be a number from 1 to 100');
    const { commits, more } = await github(env).listCommits(refOf(env), page);
    const changes = commits.flatMap((c): ChangeSummary[] => {
      const text = commitText(c.message, by);
      return text ? [{ commit: c.sha, text, at: c.date }] : [];
    });
    return json({ changes, next: more ? page + 1 : null } satisfies ChangesPage);
  } catch (err) {
    return fail(err);
  }
}
