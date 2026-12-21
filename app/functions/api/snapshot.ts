// GET /api/snapshot[?fresh=1]: the dashboard snapshot.

import { type Ctx, fail, github, json, refOf } from '../lib/http';
import { getSnapshot } from '../lib/snapshot';

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  try {
    // The /api middleware authenticates only the dashboard audience. In production
    // stream this private repo at its configured ref, never a client-supplied path.
    // Parsing the entire archive here would exceed the free Worker CPU budget.
    if (env.VAULT_ACCESS) {
      const gh = github(env);
      const ref = refOf(env);
      const sha = await gh.resolveRef(ref);
      if (!/^[0-9a-f]{40}$/.test(sha)) return json({ error: 'invalid_commit' }, 502);
      return new Response(await gh.archive(sha), {
        headers: {
          'Content-Type': 'application/gzip',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': 'attachment; filename="vault.tar.gz"',
          'X-Vault-Repo': encodeURIComponent(gh.repo),
          'X-Vault-Ref': encodeURIComponent(ref),
          'X-Vault-Sha': sha,
        },
      });
    }
    const fresh = new URL(request.url).searchParams.get('fresh') === '1';
    return json(await getSnapshot(github(env), refOf(env), fresh));
  } catch (err) {
    return fail(err);
  }
}
