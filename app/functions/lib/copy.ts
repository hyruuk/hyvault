// GET /widget?copy=1: the whole vault for the phone's own search, only when
// the vault says so (`phone_search: true` in config.yaml).

import { parse as parseYaml } from 'yaml';
import type { GitHub } from './github';
import { json } from './http';

export async function vaultCopy(request: Request, gh: Pick<GitHub, 'resolveRef' | 'getFile' | 'archive'>, ref: string): Promise<Response> {
  const since = new URL(request.url).searchParams.get('since');
  if (since !== null && !/^[0-9a-f]{40}$/.test(since)) return json({ error: 'invalid_revision' }, 400);
  const head = await gh.resolveRef(ref);
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error('Invalid branch head');
  // Turning it off is a commit too, so an unchanged head still allows it.
  if (since === head) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  const config = parseYaml((await gh.getFile('config.yaml', head))?.text ?? '') as { phone_search?: unknown } | null;
  if (config?.phone_search !== true) return json({ error: 'phone_search_off' }, 403);
  // Streamed as it is: reading it here would exceed the free Worker CPU budget.
  return new Response(await gh.archive(head), {
    headers: { 'Content-Type': 'application/gzip', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Vault-Commit': head },
  });
}
