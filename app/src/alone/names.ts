// Who uses the vault, read from the vault itself: config.yaml, then
// .hyvault/install.json, as cli/src/hyvault/settings.py does. A dashboard
// online has the same values fixed when it is built.

import { parse } from 'yaml';
import { fromUtf8 } from '../../functions/lib/bytes';

export interface Names { owner?: string; agent?: string; agentName?: string; codeName?: string; timezone: string }

/** Two identifiers that can be told apart in the files. */
export const areRoles = (owner: string, agent: string) => owner !== agent &&
  [owner, agent].every((id) => /^[a-z][a-z0-9-]{0,39}$/.test(id) && !['any', 'app', 'action', 'code'].includes(id));

export function namesOf(files: Array<{ path: string; data: Uint8Array }>): Names {
  const read = (path: string, how: (text: string) => unknown): Record<string, unknown> => {
    const file = files.find((f) => f.path === path);
    try {
      const value = file && how(fromUtf8(file.data));
      return value && typeof value === 'object' ? value as Record<string, unknown> : {};
    } catch { return {}; }
  };
  const all = { ...read('.hyvault/install.json', JSON.parse), ...read('config.yaml', parse) };
  const role = (key: string) => typeof all[key] === 'string' ? all[key] : undefined;
  const owner = role('owner_id'), agent = role('agent_id');
  const valid = areRoles(owner ?? 'owner', agent ?? 'agent');
  const name = (key: string) => typeof all[key] === 'string' && all[key].trim() ? all[key].trim().slice(0, 40) : undefined;
  let timezone = 'UTC';
  try { timezone = new Intl.DateTimeFormat('en', { timeZone: String(all.timezone ?? 'UTC') }).resolvedOptions().timeZone; } catch { /* unknown */ }
  return { ...(valid ? { owner, agent } : {}), agentName: name('agent_name'), codeName: name('code_name'), timezone };
}
