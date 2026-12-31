// GET /api/picture?path=…: a picture of the vault. The archive leaves them out,
// so each one is read when a note shows it.

import { isPicture } from '../../shared/paths';
import { HttpError } from '../lib/github';
import { bad, type Ctx, fail, github, refOf } from '../lib/http';

const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  try {
    const path = new URL(request.url).searchParams.get('path') ?? '';
    if (!isPicture(path)) throw bad(`not a picture: ${path}`);
    const bytes = await github(env).picture(path, refOf(env));
    if (!bytes) throw new HttpError(404, 'not_found', `${path} does not exist`);
    return new Response(bytes as BodyInit, {
      headers: { 'Content-Type': TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()], 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (err) {
    return fail(err);
  }
}
