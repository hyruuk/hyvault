// Access service credentials authorize this read-only route, never /api.
import { nowIn, addDays } from '../shared/dates';
import { refusedSet } from '../shared/refused';
import { scene, type Edge } from '../shared/scene';
import { allowed } from './lib/access';
import { type Ctx, github, json, refOf } from './lib/http';
import { gunzip, parseTar, stripTop } from './lib/tar';
import { parseFile } from '../shared/frontmatter';
import { visibleOnWidget, activeView, defaultWidgetSettings, parseWidgetSettings, selectWidgetTitles } from '../shared/widget';
import { WIDGET_PATH } from './lib/widget-config';
import type { Item } from '../shared/types';
import type { GitHub } from './lib/github';

export const titles = (items: Item[]) => selectWidgetTitles(items, defaultWidgetSettings);

export async function widgetData(archive: Uint8Array, today = nowIn().date, now = Date.now(), modern = true) {
  const { entries } = parseTar(await gunzip(archive));
  const candidates: Item[] = [];
  const decoder = new TextDecoder();
  const files = new Map(entries.filter(e=>e.kind === '0').map(e=>[stripTop(e.path),e.data]));
  const read = (path:string) => JSON.parse(decoder.decode(files.get(path)) || 'null');
  const config = files.has(WIDGET_PATH) ? parseWidgetSettings(read(WIDGET_PATH)) : defaultWidgetSettings;
  const selected = modern ? activeView(config,now) : config.view ?? 'tasks';
  const view = modern || ['tasks','zen','graph','week'].includes(selected) ? selected : 'tasks';
  const wantsProjects = ['zen','garden','orbits'].includes(view);
  const wantsNotes = ['tree','universe','idea'].includes(view);
  const rawThemes = wantsNotes && view!=='idea' ? read('knowledge/themes.json')?.themes : [];
  const graph = view === 'graph' ? read('knowledge/graph.json') : null;
  const edges: Edge[] = Array.isArray(graph?.edges) ? graph.edges : [];
  const endpoints = new Set(edges.flatMap(e=>[e?.source,e?.target]));
  const start = addDays(today,view==='heatmap' ? -89 : -13);
  let hasIdea = false;
  for (const [path,bytes] of files) {
    const task = /^tasks\/[^/]+\.md$/.test(path);
    if (!task && !(wantsProjects && /^projects\/[^/]+\.md$/.test(path)) &&
        !(path.startsWith('notes/') && path.endsWith('.md') && (wantsNotes || endpoints.has(path)))) continue;
    if (view === 'idea' && !task && hasIdea) continue;
    const source = decoder.decode(bytes);
    if (task && !source.includes('today') && !(view==='tide' && /^(due|scheduled|follow_up):/m.test(source))) {
      if (!wantsProjects && view!=='week' && view!=='heatmap') continue;
      const done = source.match(/^done:\s*['"]?(\d{4}-\d{2}-\d{2})/m);
      if (!done || done[1] < start || done[1] > today) continue;
    }
    const { fm, error } = parseFile(source);
    const type = task ? 'task' : path.startsWith('projects/') ? 'project' : 'note';
    if (error || fm.type !== type) continue;
    const item = { path, type, fm, body: '', sha: '' };
    if (type === 'note' && /^notes\/(?!.*\/\.)[^.].*\.md$/.test(path) && visibleOnWidget(item)) hasIdea = true;
    candidates.push(item);
  }
  const drawing = scene(candidates,{...config,view},today,edges,refusedSet(graph && read('knowledge/refused.json')),
    Array.isArray(rawThemes) ? rawThemes : [],modern);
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
  const query = new URL(request.url).searchParams;
  const since = query.get('since');
  const modern = query.get('v')==='4';
  if (since !== null && !/^[a-f0-9]{32}$/.test(since)) return json({ error: 'invalid_revision' }, 400);
  const unchanged = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  // Watch the authoritative ref across isolates, including changes made outside
  // the app. No client-supplied commit, task path or alternate branch is used.
  for (let attempt = 0; attempt <= 5; attempt++) {
    if (attempt) await wait(request.signal);
    if (request.signal.aborted) return unchanged();
    const head = await gh.resolveRef(ref);
    if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Invalid branch head');
    const now = Date.now();
    const today = nowIn(timeZone,new Date(now)).date;
    // All supported rotation periods are multiples of 20 minutes.
    const slot = modern ? String(Math.floor(now / 1200000)) : '';
    const revision = await revisionOf(head + today + slot, versionCode);
    if (since !== revision) {
      const data = await widgetData(await gh.tarball(head),today,now,modern);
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
