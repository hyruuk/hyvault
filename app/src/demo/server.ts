// The dashboard's server inside the page, for the public demo: the same
// handlers as in functions/, over a vault in memory. Nothing leaves the page.

import * as alerts from '../../functions/api/alerts';
import * as changes from '../../functions/api/changes';
import * as commit from '../../functions/api/commit';
import * as create from '../../functions/api/create';
import * as picture from '../../functions/api/picture';
import * as refuse from '../../functions/api/refuse';
import * as undo from '../../functions/api/undo';
import * as write from '../../functions/api/write';
import { json, type Ctx, type Env } from '../../functions/lib/http';
import { snapshotFromFiles } from '../../functions/lib/snapshot';
import type { MemoryGitHub } from './github';

type Handler = (ctx: Ctx) => Response | Promise<Response>;
const routes: Record<string, { onRequestGet?: Handler; onRequestPost?: Handler }> = { alerts, changes, commit, create, picture, refuse, undo, write };

/** A `fetch` that answers the calls of the dashboard and of its handlers. */
export function demoFetch(github: MemoryGitHub, otherwise: typeof fetch): typeof fetch {
  const env: Env = { GITHUB_TOKEN: 'demo', VAULT_REPO: 'demo/vault' };
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'https://demo.invalid');
    if (url.origin === 'https://api.github.com') return github.fetch(url.href, init);
    const name = /^\/api\/([a-z]+)$/.exec(url.pathname)?.[1];
    if (!name) return otherwise(input, init);
    if (name === 'snapshot') return json(await snapshotFromFiles(github.files(), { repo: 'demo/vault', ref: 'main', sha: github.head.sha }));
    const handler = init?.method === 'POST' ? routes[name]?.onRequestPost : routes[name]?.onRequestGet;
    if (!handler) return json({ error: 'not_found' }, 404);
    return handler({ env, request: new Request(url, { method: init?.method, headers: init?.headers, body: init?.body }) });
  };
}
