import { selectionRevision, widgetPoints } from '../../shared/points';
import { aggregateHeader } from './widget-header';
// What the widget of the phone shows. The app prepares it by itself, in a hidden
// page (src/alone/feed.ts). The dashboard online does not serve it.
import { commitText } from '../../shared/changes';
import { nowIn, addDays } from '../../shared/dates';
import { slugOf } from '../../shared/tasks';
import { refusedSet } from '../../shared/refused';
import { scene, type Edge } from '../../shared/scene';
import { json } from './http';
import { gunzip, parseTar, stripTop } from './tar';
import { parseFile } from '../../shared/frontmatter';
import { views, type View, type WidgetSettings, visibleOnWidget, activeView, defaultWidgetSettings, parseWidgetSettings, selectWidgetTasks, selectWidgetTitles } from '../../shared/widget';
import { WIDGET_PATH } from './widget-config';
import { guessType, isContentPath } from '../../shared/paths';
import { checkFeed, isStickySource, mayMatter, noteLines, short, stickyBrief, stickyFeed, stickyLines, stickyRows } from '../../shared/sticky';
import { itemRef } from '../../shared/refs';
import { firstSettings, phoneSettings, type PhoneSettings } from '../../shared/phone';
import type { Item } from '../../shared/types';
import type { GitHub } from './github';

export const titles = (items: Item[], today = nowIn().date) => selectWidgetTitles(items, defaultWidgetSettings, today);

export async function widgetData(archive: Uint8Array, today = nowIn().date, now = Date.now(), modern = true, swipe = false, interactive = false, r?: string, grouped = false, checks = false, phone?: PhoneSettings | 'first',
    lastAction?: (files: Map<string,Uint8Array>, hidden: string[]) => Promise<LastAction | undefined>) {
  const { entries } = parseTar(await gunzip(archive));
  const candidates: Item[] = [];
  const decoder = new TextDecoder();
  const files = new Map(entries.filter(e=>e.kind === '0').map(e=>[stripTop(e.path),e.data]));
  const read = (path:string) => JSON.parse(decoder.decode(files.get(path)) || 'null');
  const saved = files.has(WIDGET_PATH) ? parseWidgetSettings(read(WIDGET_PATH)) : defaultWidgetSettings;
  // A phone that starts without any settings shows reminders and ideas.
  const start: WidgetSettings = files.has(WIDGET_PATH) ? saved : {...defaultWidgetSettings,sticky:true};
  const config: WidgetSettings = !phone ? saved : phone === 'first' ? start : {...defaultWidgetSettings,limit:phone.limit,
    showLabels:phone.names,...(phone.notes ? {sticky:true} : {}),hidden:await hiddenSlugs([...files.keys()],phone.hide)};
  // The illustration stack never competes with the separate Today list.
  const available = (Object.keys(views) as View[]).filter(v=>v!=='tasks');
  // Since version 0.15 the phone picks among all the pictures itself.
  const cycle = phone ? [] : config.rotation?.views.filter(v=>v!=='tasks') ?? [];
  const order = cycle.length >= 2 ? cycle : available;
  const preferred = config.view && config.view !== 'tasks' ? config.view : 'zen';
  const first = config.rotation && !phone ? order[Math.floor(now/(60000*config.rotation.minutes)) % order.length] : preferred;
  const offset = Math.max(0,order.indexOf(first));
  const stack = [...order.slice(offset),...order.slice(0,offset)];
  const selected = swipe ? first : modern ? activeView(config,now) : config.view ?? 'tasks';
  const view = modern || ['tasks','zen','graph','week'].includes(selected) ? selected : 'tasks';
  const needs = (...ids:View[]) => ids.some(id=>swipe ? stack.some(v=>v===id) : id===view);
  const wantsProjects = needs('zen','garden','orbits');
  const wantsNotes = needs('tree','universe','idea');
  // Older apps have no room for reminders and reject long rows.
  const sticky = swipe && config.sticky === true;
  const rawThemes = needs('universe') ? read('knowledge/themes.json')?.themes : [];
  const graph = needs('graph') ? read('knowledge/graph.json') : null;
  const edges: Edge[] = Array.isArray(graph?.edges) ? graph.edges : [];
  const endpoints = new Set(edges.flatMap(e=>[e?.source,e?.target]));
  const from = addDays(today,needs('heatmap') ? -89 : -13);
  let hasIdea = false;
  for (const [path,bytes] of files) {
    const task = /^tasks\/[^/]+\.md$/.test(path);
    if (!task && !((wantsProjects || sticky) && /^projects\/[^/]+\.md$/.test(path)) &&
        !(path.startsWith('notes/') && path.endsWith('.md') && (wantsNotes || endpoints.has(path)))) continue;
    if (!swipe && view === 'idea' && !task && hasIdea) continue;
    const source = decoder.decode(bytes);
    if (task && !needs('zen') && !(sticky && mayMatter(source)) && !source.includes('today') && !/^pinned:/m.test(source) && !(needs('tide') && /^(due|scheduled|follow_up):/m.test(source))) {
      if (!wantsProjects && !needs('week','heatmap')) continue;
      const done = source.match(/^done:\s*['"]?(\d{4}-\d{2}-\d{2})/m);
      if (!done || done[1] < from || done[1] > today) continue;
    }
    const { fm, error } = task ? parseFile(source) : aggregateHeader(source);
    const type = task ? 'task' : path.startsWith('projects/') ? 'project' : 'note';
    if (error || fm.type !== type) continue;
    const item = { path, type, fm, body: '', sha: '' };
    if (type === 'note' && /^notes\/(?!.*\/\.)[^.].*\.md$/.test(path) && visibleOnWidget(item)) hasIdea = true;
    candidates.push(item);
  }
  const refused = refusedSet(graph && read('knowledge/refused.json'));
  const render = (id:View) => scene(candidates,{...config,view:id},today,edges,refused,
    Array.isArray(rawThemes) ? rawThemes : [],modern);
  const themes = Array.isArray(rawThemes) ? rawThemes.filter(t=>typeof t?.id === 'string' && t.id.trim())
    .map(t=>({id:t.id as string,label:typeof t.label==='string' && t.label.trim() ? t.label : 'Theme',
      notes:Array.isArray(t.notes) ? t.notes.filter((p:unknown)=>typeof p==='string') : []})) : [];
  const gallery = swipe ? await Promise.all(stack.map(async id=>{
    if (!interactive) return {id,...render(id)!};
    const {drawing,points,refs,bubble} = await widgetPoints(id,candidates,today,edges,refused,themes,{...config,hidden:[]});
    const names = config.showLabels!==false;
    // Never serialize the browser's links, paths, or note bodies.
    return {id,r,...drawing!,...(checks && names && bubble ? {bubble} : {}),points:points.map(({x,y,label},i)=>({
      x,y,label:names ? label : views[id]+' · '+(i+1),...(checks && refs[i] ? {ref:refs[i]} : {}),
    }))};
  })) : undefined;
  const drawing = interactive ? undefined : gallery ? gallery[0] : render(view);
  const { theme, layout } = config;
  const last = await lastAction?.(files,config.hidden);
  const titles = selectWidgetTitles(candidates,config,today);
  const lines = sticky ? stickyLines([...candidates,...stickySources(files,candidates,today)],config,today) : [];
  // Older APKs reject the entire update if any row exceeds 100 characters.
  return { titles:!swipe ? titles.map(t=>t.slice(0,100)) : grouped ? titles : stickyRows(titles,lines),
    settings:{theme,layout,...(last ? {last} : {}),...(phone === 'first' ? {first:firstSettings(start)} : {}),...(grouped && lines.length ? {sticky:{r,groups:checks ? await checkFeed(lines) : stickyFeed(lines)}} : {}),
      ...(checks ? {refs:await Promise.all(selectWidgetTasks(candidates,config,today).map(itemRef))} : {}),...(interactive ? {minutes:phone ? 0 : config.rotation?.minutes ?? 0} : {}),...(drawing ? {drawing} : {}),...(gallery ? {gallery} : {})} };
}

export interface LastAction { by: string; text: string; at: string }
type History = Partial<Pick<GitHub, 'listCommits' | 'commitFiles'>>;

/** The newest thing the assistant did, unless it touched something that stays off the widget: then the one before. */
async function lastActionOf(gh: History, head: string, who: {agent: string; name: string}, files: Map<string,Uint8Array>, hidden: string[]): Promise<LastAction | undefined> {
  const shows = (path: string, source: string) => visibleOnWidget({path,type:guessType(path),...aggregateHeader(source),body:'',sha:''}) &&
    !(path.startsWith('tasks/') && hidden.includes(slugOf(path)));
  try {
    // Most often it is among the first ones. The whole page is ten times larger.
    for (const per of [20,100]) {
      const { commits } = await gh.listCommits!(head,1,per);
      const mine = commits.flatMap(c=>{ const text = commitText(c.message,who.agent); return text ? [{...c,text}] : []; });
      for (const {sha,text,date} of mine.slice(0,5)) {
        const changed = (await gh.commitFiles!(sha)).files;
        const known = changed.every(({path,diff})=>{
          const now = files.get(path);
          // A removed file is read from what the commit took away.
          return shows(path,now ? new TextDecoder().decode(now) : (diff ?? '').split('\n').filter(l=>/^[- ]/.test(l)).map(l=>l.slice(1)).join('\n'));
        });
        if (known) return {by:who.name,text:short(text),at:date};
      }
      if (mine.length || commits.length < per) return undefined;
    }
  } catch { /* the widget does without it */ }
  return undefined;
}

async function hiddenSlugs(paths: string[], refs: string[]): Promise<string[]> {
  if (!refs.length) return [];
  const tasks = paths.filter(path=>/^tasks\/[^/.][^/]*\.md$/.test(path));
  const known = await Promise.all(tasks.map(path=>itemRef({path,type:'task'})));
  return tasks.filter((_,i)=>refs.includes(known[i])).map(slugOf);
}

/** The recent briefs and the few files other than tasks that the assistant's note links to. */
function stickySources(files: Map<string,Uint8Array>, known: Item[], today: string): Item[] {
  const decoder = new TextDecoder();
  const seen = new Set(known.map(it=>it.path));
  const load = (path: string, parse: (source: string) => {fm: Item['fm']; body?: string; error?: string}): Item => {
    const { fm, body = '', error } = parse(decoder.decode(files.get(path)));
    return { path, type:typeof fm.type === 'string' ? fm.type : guessType(path), fm, body, sha:'', ...(error ? {error} : {}) };
  };
  const briefs = [...files.keys()].filter(path=>isStickySource(path,today)).map(path=>load(path,parseFile));
  const linked = new Set(noteLines(stickyBrief(briefs,today)).flatMap(line=>line.links));
  // An unread task file is finished or unreadable: its line is left out.
  return [...briefs, ...[...linked].filter(path=>!path.startsWith('tasks/') && !seen.has(path) && isContentPath(path) && files.has(path))
    .slice(0,10).map(path=>load(path,aggregateHeader))];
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

export async function feed(request: Request, gh: Pick<GitHub, 'resolveRef' | 'tarball'> & History,
    ref: string, versionCode: number, wait = pause, timeZone?: string, who?: {agent: string; name: string}) {
  const query = new URL(request.url).searchParams;
  const since = query.get('since');
  const local = query.get('v')==='7';
  const interactive = local || query.get('v')==='6';
  const swipe = interactive || query.get('v')==='5';
  const modern = swipe || query.get('v')==='4';
  // Sent by app version 0.10 next to v=7, which older servers understand.
  const grouped = local && query.get('sticky')==='1';
  // Sent by app version 0.14: each line comes with what it opens or ticks.
  const checks = grouped && query.get('check')==='1';
  // Sent by app version 0.15, which keeps its own settings.
  const own = checks && query.get('own')==='1' ? phoneSettings(query) ?? (query.has('limit') ? null : 'first') : undefined;
  if (own === null) return json({ error: 'invalid_settings' }, 400);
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
    // v7 cycles locally without another vault download.
    const slot = local ? '/7-garden' : modern ? String(Math.floor(now / 1200000)) : '';
    const revision = await revisionOf(head + today + slot + (interactive ? '/6' : swipe ? '/5' : '') + (grouped ? '/sticky' : '') + (checks ? '/check' : '') + (own ? '/own/' + JSON.stringify(own) : ''), versionCode);
    if (since !== revision) {
      const data = await widgetData(await gh.tarball(head),today,local ? 0 : now,modern,swipe,interactive,
        interactive ? await selectionRevision(head,today) : undefined,grouped,checks,own,
        own && who ? (files,hidden)=>lastActionOf(gh,head,who,files,hidden) : undefined);
      return json({ ...data, revision, versionCode });
    }
  }
  return unchanged();
}
