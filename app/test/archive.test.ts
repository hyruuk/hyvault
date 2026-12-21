import { afterEach, expect, it, vi } from 'vitest';
import { onRequestGet } from '../functions/api/snapshot';
import { onRequest } from '../functions/api/_middleware';
import { api } from '../src/api';
import { buildTar, gzip } from './helpers';

const env = { VAULT_REPO: 'example/private-data', VAULT_ACCESS: '{}', GITHUB_TOKEN: 'fixture', VAULT_REF: 'main' };
const request = new Request('https://example.org/api/snapshot?ref=untrusted');
const sha = 'a'.repeat(40);
const url = 'https://codeload.github.com/example/private-data/legacy.tar.gz/' + sha + '?signature=temporary';

afterEach(() => vi.unstubAllGlobals());

it('requires a dashboard JWT before opening the stream', async () => {
  const next = vi.fn(() => onRequestGet({ env, request }));
  expect((await onRequest({ env, request, next })).status).toBe(403);
  expect(next).not.toHaveBeenCalled();
});

it('streams only the configured ref and leaves parsing to the authenticated client', async () => {
  const tar = await gzip(buildTar([{ path: 'top/tasks/t.md', content: '---\ntype: task\ntitle: T\n---\nHello' }], sha));
  const upstream = vi.fn(async (input: string, init: RequestInit) => {
    expect(init.redirect).toBe('manual');
    if (input === url) {
      expect(new Headers(init.headers).has('Authorization')).toBe(false);
      return new Response(tar as BodyInit, { headers: { 'X-Private': 'upstream' } });
    }
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture');
    if (input.endsWith('/commits/main')) return new Response(sha);
    if (input.endsWith('/tarball/' + sha)) return Response.redirect(url, 302);
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', upstream);
  const response = await onRequestGet({ env, request });
  expect(response.status).toBe(200);
  expect(response.headers.has('X-Private')).toBe(false);
  expect(response.headers.has('Location')).toBe(false);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  vi.stubGlobal('fetch', async () => response);
  const snapshot = await api.snapshot(true);
  expect(snapshot).toMatchObject({ sha, ref: 'main', repo: 'example/private-data' });
  expect(snapshot.items.map(item => item.path)).toEqual(['tasks/t.md']);
});

it('does not forward unexpected redirects or signed URLs in error messages', async () => {
  const upstream = vi.fn().mockResolvedValueOnce(new Response(sha))
    .mockResolvedValueOnce(Response.redirect('https://example.org/?signature=temporary', 302));
  vi.stubGlobal('fetch', upstream);
  const response = await onRequestGet({ env, request });
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain('temporary');
  expect(upstream).toHaveBeenCalledTimes(2);
});
