// Access service credentials authorize this read-only route, never /api.
import { nowIn, addDays } from '../shared/dates';
import { refusedSet } from '../shared/refused';
import { scene, type Edge } from '../shared/scene';
import { allowed } from './lib/access';
import { type Ctx, github, json, refOf } from './lib/http';
import { gunzip, parseTar, stripTop } from './lib/tar';
import { parseFile } from '../shared/frontmatter';
import { defaultWidgetSettings, parseWidgetSettings, selectWidgetTitles } from '../shared/widget';
import { WIDGET_PATH } from './lib/widget-config';
import type { Item } from '../shared/types';
import type { GitHub } from './lib/github';

export const titles = (items: Item[]) => selectWidgetTitles(items, defaultWidgetSettings);

export async function widgetData(archive: Uint8Array, today = nowIn().date) {
  const { entries } = parseTar(await gunzip(archive));
  const candidates: Item[] = [];
  const decoder = new TextDecoder();
  const files = new Map(entries.filter(e=>e.kind === '0').map(e=>[stripTop(e.path),e.data]));
  const read = (path:string) => JSON.parse(decoder.decode(files.get(path)) || 'null');
  const config = files.has(WIDGET_PATH) ? parseWidgetSettings(read(WIDGET_PATH)) : defaultWidgetSettings;
  const graph = config.view === 'graph' ? read('knowledge/graph.json') : null;
  const edges: Edge[] = Array.isArray(graph?.edges) ? graph.edges : [];
  const endpoints = new Set(edges.flatMap(e=>[e?.source,e?.target]));
  const days = new Set(Array.from({length:14},(_,i)=>addDays(today,-i)));
  for (const [path,bytes] of files) {
    const task = /^tasks\/[^/]+\.md$/.test(path);
    if (!task && !(config.view === 'zen' && /^projects\/[^/]+\.md$/.test(path)) &&
        !(path.startsWith('notes/') && endpoints.has(path))) continue;
    const source = decoder.decode(bytes);
    if (task && !source.includes('today')) {
      if (config.view !== 'zen' && config.view !== 'week') continue;
      const done = source.match(/^done:\s*['"]?(\d{4}-\d{2}-\d{2})/m);
      if (!done || !days.has(done[1])) continue;
    }
    const { fm, error } = parseFile(source);
    const type = task ? 'task' : path.startsWith('projects/') ? 'project' : 'note';
    if (!error && fm.type === type) candidates.push({ path, type, fm, body: '', sha: '' });
  }
  const drawing = scene(candidates,config,today,edges,refusedSet(graph && read('knowledge/refused.json')));
  // Project only display attributes. Hidden and pinned slugs stay private.
  const { theme, layout, showHeader } = config;
  return { titles: selectWidgetTitles(candidates, config), settings: { theme, layout, showHeader, ...(drawing ? {drawing} : {}) } };
}

export async function widgetTitles(archive: Uint8Array) {
  return (await widgetData(archive)).titles;
}

async function revisionOf(head: string, version: number) {
  const bytes = new TextEncoder().encode(head + '/' + version);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.subarray(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function pause(signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    const timer = setTimeout(finish, 12000);
    signal.addEventListener('abort', finish, { once: true });
    if (signal.aborted) finish();
  });
}

export async function feed(request: Request, gh: Pick<GitHub, 'resolveRef' | 'tarball'>,
    ref: string, versionCode: number, wait = pause, timeZone?: string) {
  const since = new URL(request.url).searchParams.get('since');
  if (since !== null && !/^[a-f0-9]{32}$/.test(since)) return json({ error: 'invalid_revision' }, 400);
  const unchanged = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  // Watch the authoritative ref across isolates, including changes made outside
  // the app. No client-supplied commit, task path or alternate branch is used.
  for (let attempt = 0; attempt <= 5; attempt++) {
    if (attempt) await wait(request.signal);
    if (request.signal.aborted) return unchanged();
    const head = await gh.resolveRef(ref);
    if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Invalid branch head');
    const today = nowIn(timeZone).date;
    const revision = await revisionOf(head + today, versionCode);
    if (since !== revision) {
      const data = await widgetData(await gh.tarball(head),today);
      return json({ ...data, revision, versionCode });
    }
  }
  return unchanged();
}

export async function onRequest({ request, env }: Ctx) {
  if (request.method !== 'GET') return json({ error: 'read_only' }, 405);
  if (!await allowed(request, env, true)) return json({ error: 'forbidden' }, 403);
  try {
    const version = Number(env.WIDGET_VERSION);
    return await feed(request, github(env), refOf(env), Number.isSafeInteger(version) && version > 0 ? version : 1, undefined, env.HYVAULT_TIMEZONE);
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
