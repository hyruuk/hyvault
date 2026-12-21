// GET /api/item?path=…: one file, fresh from GitHub, with its blob sha.

import { parseFile } from '../../shared/frontmatter';
import { guessType, isContentPath } from '../../shared/paths';
import type { Item } from '../../shared/types';
import { HttpError } from '../lib/github';
import { bad, type Ctx, fail, github, json, refOf } from '../lib/http';

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  try {
    const path = new URL(request.url).searchParams.get('path') ?? '';
    if (!isContentPath(path)) throw bad(`not a content path: ${path}`);
    const file = await github(env).getFile(path, refOf(env));
    if (!file) throw new HttpError(404, 'not_found', `${path} does not exist`);
    const { fm, body, error } = parseFile(file.text);
    const item: Item = { path, type: typeof fm.type === 'string' ? fm.type : guessType(path), fm, body, sha: file.sha };
    if (error) item.error = error;
    return json(item);
  } catch (err) {
    return fail(err);
  }
}
