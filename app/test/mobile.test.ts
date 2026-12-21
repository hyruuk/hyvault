import { buildTar, gzip } from './helpers';
import { expect, it, vi } from 'vitest';
import { generateKeyPair, SignJWT } from 'jose';
import { allowed } from '../functions/lib/access';
import { onRequest, titles, widgetTitles } from '../functions/widget';
import { memoryDay, buildMemory } from '../src/lib/memory';
import type { Item } from '../shared/types';

const pair = await generateKeyPair('RS256');
vi.mock('jose', async importOriginal => ({
  ...await importOriginal<typeof import('jose')>(),
  createRemoteJWKSet: () => async () => pair.publicKey,
}));
const settings = { team: 'example', host: 'v.example.org', email: 'a@example.org', dashboardAud: 'web', widgetAud: 'phone', widgetClient: 'device.access' };
const env = { VAULT_ACCESS: JSON.stringify(settings) };
const origin = 'https://v.example.org';
async function signed(phone: boolean, aud: string, expiry = '1h') {
  const jwt = await new SignJWT({ type: 'app', ...(phone ? { common_name: 'device.access' } : { email: settings.email }) })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer('https://example.cloudflareaccess.com')
    .setIssuedAt().setExpirationTime(expiry).setAudience([aud]).sign(pair.privateKey);
  return new Request(origin + (phone ? '/widget' : '/api/snapshot'), { headers: { 'Cf-Access-Jwt-Assertion': jwt } });
}

it('isolates widget access from all dashboard data', async () => {
  const web = await signed(false, 'web');
  const phone = await signed(true, 'phone');
  expect(await allowed(web, env)).toBe(true);
  expect(await allowed(phone, env, true)).toBe(true);
  expect(await allowed(phone, env)).toBe(false);
  expect(await allowed(phone, { VAULT_ACCESS: JSON.stringify({...settings, widgetClient:'other.access'}) }, true)).toBe(false);
  expect(await allowed(web, env, true)).toBe(false);
  expect(await allowed(await signed(true, 'web'), env)).toBe(false);
  expect(await allowed(await signed(false, 'phone'), env, true)).toBe(false);
  expect(await allowed(await signed(false, 'web', '0s'), env)).toBe(false);
  expect(await allowed(web, {})).toBe(false);
  expect(await allowed(web, { VAULT_ACCESS: JSON.stringify({...settings, email: 'b@example.org'}) })).toBe(false);
  expect(await allowed(new Request('https://preview.example.org', web), env)).toBe(false);
  expect(await allowed(new Request('http://localhost'), {})).toBe(false);
  expect(await allowed(new Request(origin), {LOCAL_DEV:'1'})).toBe(false);
  expect((await onRequest({request: new Request(origin + '/widget'), env})).status).toBe(403);
  expect((await onRequest({request: new Request(origin + '/widget', {method:'POST'}), env})).status).toBe(405);
});

function task(title: string, extra = {}): Item {
  return { path: 'tasks/'+title+'.md', type: 'task', fm: {status:'today', title, ...extra}, body:'private body', sha:'abc' };
}
it('exposes only three picked titles in dashboard order', () => {
  expect(titles([task('A',{tags:['private']}), task('B',{tags:['no-widget']}), task('C',{status:'done'}),
    task('D'),task('E'),task('F'),task('G',{priority:'high'}),task('H',{status:'open'})])).toEqual(['G','D','E']);
  expect(titles([])).toEqual([]);
});
it('indexes a local day once, skipping invalid and future dates', () => {
  expect(memoryDay('2026-02-29')).toBeUndefined();
  expect(memoryDay('2026-12-21T02:00:00Z', 'America/Chicago')).toBe('2026-12-20');
  const days = buildMemory([task('A',{created:'2026-12-19',picked:'2026-12-19',due:'2026-12-22'})],
    '2026-12-21','America/Chicago');
  expect([...days.keys()]).toEqual(['2026-12-19']);
  expect(days.get('2026-12-19')?.size).toBe(1);
});

it('offers a new sign-in after an Access redirect without replaying the request', async () => {
  const { refresh, getState } = await import('../src/store');
  const fetch = vi.fn().mockResolvedValue({type:'opaqueredirect'});
  vi.stubGlobal('fetch', fetch);
  try {
    await refresh();
    expect(getState().needsLogin).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({redirect:'manual'}));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('does not expose private titles or unrelated content in a cold archive', async () => {
  const task = '---\ntype: task\nstatus: today\ntitle: Read\n';
  const archive = await gzip(buildTar([
    {path:'repo/tasks/one.md', content:task+'---\nsecret body'},
    {path:'repo/tasks/two.md', content:task+'tags: [private]\n---\n'},
    {path:'repo/tasks/three.md', content:task.replace('today', 'open')+'---\ntoday'},
    {path:'repo/notes/private.md', content:task+'---\n'},
  ]));
  expect(await widgetTitles(archive)).toEqual(['Read']);
});
