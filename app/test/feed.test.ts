import { expect, it, vi, afterEach } from 'vitest';
import { feed, widgetData } from '../functions/widget';
import { defaultWidgetSettings as defaults } from '../shared/widget';
import { buildTar, gzip, mockFetch, contentsRes, jsonRes } from './helpers';
import { onRequestGet, onRequestPost } from '../functions/api/widget-settings';
import { WIDGET_PATH } from '../functions/lib/widget-config';

const origin = 'https://example.org/widget';
const head = 'a'.repeat(40);
const next = 'b'.repeat(40);
const tasks = ['alpha','beta','gamma'].map(name => ({
  path: 'repo/tasks/' + name + '.md',
  content: '---\ntype: task\nstatus: today\ntitle: ' + name.toUpperCase() + '\n---\nsecret',
}));
const settings = { ...defaults, theme: 'forest', pinned: ['gamma'], hidden: ['alpha'], limit: 1 };
const archive = await gzip(buildTar([...tasks, {path:'repo/' + WIDGET_PATH, content:JSON.stringify(settings)}]));
afterEach(() => vi.unstubAllGlobals());

it('projects only titles and appearance and never leaks slugs', async () => {
  const data = await widgetData(archive);
  expect(data).toEqual({ titles: ['GAMMA'], settings: {theme:'forest',layout:'comfortable',showHeader:true} });
  await expect(widgetData(await gzip(buildTar([...tasks, {path:'repo/' + WIDGET_PATH, content:'{}'}])))).rejects.toThrow();
});

it('waits for a new revision before fetching the archive and also handles an APK upgrade', async () => {
  const gh = { resolveRef: vi.fn(async () => head), tarball: vi.fn(async () => archive) };
  const wait = vi.fn(async () => {});
  const res = await feed(new Request(origin), gh, 'main', 2, wait);
  const { revision } = await res.json();
  expect(revision).toMatch(/^[a-f0-9]{32}$/);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  const request = new Request(origin + '?since=' + revision);
  expect((await feed(request, gh, 'main', 2, wait)).status).toBe(204);
  expect(wait).toHaveBeenCalledTimes(5);
  expect(gh.tarball).toHaveBeenCalledTimes(1);
  expect((await (await feed(request, gh, 'main', 3, wait)).json()).versionCode).toBe(3);
  gh.resolveRef.mockResolvedValueOnce(head).mockResolvedValueOnce(next);
  expect((await feed(request, gh, 'main', 2, wait)).status).toBe(200);
  expect(gh.tarball).toHaveBeenLastCalledWith(next);
  expect((await feed(new Request(origin+'?since=x'), gh, 'main', 2, wait)).status).toBe(400);
  const controller = new AbortController();
  controller.abort();
  expect((await feed(new Request(request, {signal:controller.signal}), gh, 'main', 2, wait)).status).toBe(204);
});

it('persists settings at a fixed path with branch and blob conflicts', async () => {
  const env = { GITHUB_TOKEN:'fixture', VAULT_REPO:'demo/data' };
  const { fn, calls } = mockFetch([c=>c.method==='PUT' ? jsonRes({content:{sha:'new'},commit:{sha:'commit'}}) :
    contentsRes(WIDGET_PATH,JSON.stringify(defaults),'old')]);
  vi.stubGlobal('fetch',fn);
  const post = (body:unknown) => onRequestPost({env,request:new Request(origin,{method:'POST',body:JSON.stringify(body)})});
  expect(await (await onRequestGet({env,request:new Request(origin)})).json()).toEqual({settings:defaults,sha:'old'});
  expect((await post({settings,ref:'other',sha:'old'})).status).toBe(409);
  expect((await post({settings:{},ref:'main',sha:'old'})).status).toBe(400);
  expect((await post({settings,ref:'main',sha:null})).status).toBe(409);
  expect((await post({settings,ref:'main',sha:'old'})).status).toBe(200);
  expect(calls.filter(c=>c.method==='PUT')).toHaveLength(1);
  expect(calls.at(-1)?.url.endsWith(WIDGET_PATH)).toBe(true);
});
