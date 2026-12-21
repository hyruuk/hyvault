import { afterWrite, alertConfig } from '../lib/alert';
// Runs before every /api/* handler.
// Writes must be same-origin JSON requests: a cross-site form or script can
// then not trigger a commit (JSON content type forces a CORS preflight, and
// the Origin, when sent, must be ours). Authentication itself is Cloudflare
// Access's job in stage 2.

import { allowed } from '../lib/access';
import { json, type Env } from '../lib/http';

interface MiddlewareCtx {
  env: Env;
  request: Request;
  next: () => Promise<Response>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export async function onRequest({ request, env, next, waitUntil }: MiddlewareCtx): Promise<Response> {
  if (!await allowed(request, env)) return json({ error: 'forbidden' }, 403);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const type = request.headers.get('Content-Type') ?? '';
    if (!type.startsWith('application/json')) return json({ error: 'bad_request', message: 'JSON body expected' }, 415);
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) return json({ error: 'forbidden', message: 'cross-origin write refused' }, 403);
  }
  const response = await next();
  if (request.method === "POST" && response.ok && request.headers.get("X-Hyvault-Alert") === "1" && alertConfig(env)) {
    const delivery = afterWrite(env,response.clone());
    if (waitUntil) waitUntil(delivery);
    else await delivery;
  }
  return response;
}
