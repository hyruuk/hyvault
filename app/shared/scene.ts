import { readingGroups } from './reading';
import { art } from './art';
import { addDays, daysBetween, datePart, isDate } from './dates';
import { pairKey } from './refused';
import { isTodayTask, openByProject, slugOf } from './tasks';
import type { Item } from './types';
import { visibleOnWidget, views, type WidgetSettings } from './widget';

// A bounded 360 × 108 drawing. Each command starts with a palette index.
// After the color: 3 = circle, 4 = line, 5 = ellipse, 7 = stroked cubic ending in 1,
// 2 + 6n = closed cubic path. Palette bands attenuate opacity to 48% and 22%.
export interface Scene { label: string; route?: 'projects'|'themes'|'notes'|'tasks'|'idea'|'graph'|'today'; graph: boolean; shapes: number[][] }
export const palettes = {
  midnight: ['#ffda9d','#eca6b9','#855e79','#49364f','#b8c5ed'],
  paper: ['#ee9d40','#a64762','#d39791','#f1d7bc','#515489'],
  forest: ['#ffe19a','#93deba','#427f78','#23534d','#b0c9fc'],
};
export type Edge = {source:string; target:string; kind:string};
export function scene(items: Item[], config: WidgetSettings, today: string, edges: Edge[] = [], refused = new Set<string>(), themes: {notes:string[]}[] = [], modern = true, graphPaths?: string[]): Scene | undefined {
  const view = config.view;
  if (!view || view === 'tasks') return;
  const visible = items.filter(visibleOnWidget);
  if (view === 'graph') return constellation(visible, edges, refused, graphPaths);
  const start = addDays(today,view === 'heatmap' ? -89 : -13);
  const done = visible.filter(({type,path,fm}) => type === 'task' && /^tasks\/[^/.][^/]*\.md$/.test(path) &&
    !config.hidden.includes(slugOf(path)) && (fm.status === 'scheduled' || fm.status === 'done') &&
    isDate(fm.done) && datePart(fm.done) >= start && datePart(fm.done) <= today);
  const counts = Array.from({length:7},(_,i) => {
    const day = addDays(today,i-6);
    return done.filter(t => String(t.fm.done).startsWith(day)).length;
  });
  const shapes: number[][] = [];
  if (view === 'week' && !modern) {
    // Pre-v4 renderers only support lines, circles and the original palette.
    const peak=Math.max(1,...counts);
    counts.forEach((n,i)=>{
      const x=30+50*i, y=93-Math.round(75*n/peak);
      shapes.push([3,x,14,x,93],[i===6 ? 0 : 1,x,y,x,93],[n ? (i===6 ? 0 : 1) : 2,x,y,n ? 6 : 3]);
    });
    return {label:'7 DAYS  ·  '+counts.reduce((a,b)=>a+b)+' DONE',graph:false,shapes};
  }
  if (view === 'week') {
    const previous=counts.map((_,i)=>done.filter(t=>datePart(String(t.fm.done))===addDays(today,i-13)).length);
    const peak=Math.max(1,...counts,...previous);
    const y=(n:number)=>88-Math.round(67*n/peak);
    const total=(week:number[])=>week.reduce((a,b)=>a+b,0);
    // Keep both periods on the same scale. Only the current week owns tap targets.
    for (const series of [previous,counts]) {
      for (let i=0;i<6;i++) {
        const x=30+i*50, a=y(series[i]), b=y(series[i+1]);
        shapes.push([series===counts ? 1 : 9,x,a,x+23,a,x+27,b,x+50,b,1]);
      }
    }
    counts.forEach((n,i)=>{
      const x=30+i*50;
      shapes.push([9,x,y(previous[i]),2.5,2.5,0],[i===6 ? 0 : 1,x,y(n),i===6 ? 4 : 2.5]);
    });
    return { label:'7 DAYS  ·  '+total(counts)+' DONE  ·  '+total(previous)+' PREVIOUS', graph:false, shapes };
  }
  const projects = visible.filter(i => i.type === 'project' && /^projects\/[^/.][^/]*\.md$/.test(i.path) && i.fm.status === 'active')
    .sort((a,b)=>a.path.localeCompare(b.path));
  if (view !== 'zen') {
    const tasks = visible.filter(t=>t.type==='task' && !config.hidden.includes(slugOf(t.path)));
    const loads = (view==='garden' || view==='orbits' ? projects : []).map(p => {
      const slug = slugOf(p.path);
      const recent = done.filter(t=>t.fm.project===slug).length;
      return recent + (view === 'orbits' ? 3*tasks.filter(t=>isTodayTask(t,today) && t.fm.project===slug).length : 0);
    });
    if (view === 'orbits') loads.sort((a,b)=>b-a);
    const notes = new Set(visible.filter(isNote).map(t=>t.path));
    const sizes = (view === 'universe' ? themes : []).map(theme=>{
      const paths = new Set((Array.isArray(theme?.notes) ? theme.notes : []).filter(path=>notes.has(path)));
      return paths.size;
    }).filter(Boolean).sort((a,b)=>b-a);
    const branches = view==='tree' ? readingGroups(visible).map(g=>g.notes.length) : [];
    const days = Array<number>(90).fill(0);
    for (const t of done) days[89-daysBetween(datePart(String(t.fm.done)),today)]++;
    const upcoming = Array<number>(14).fill(0);
    if (view==='tide') for (const {fm} of tasks) {
      if (fm.status==='done' || fm.status==='dropped') continue;
      const dates = [fm.due,fm.scheduled,fm.status==='waiting' ? fm.follow_up : null];
      for (const day of new Set(dates.filter(isDate).map(datePart))) {
        const i = daysBetween(today,day);
        if (i>=0 && i<14) upcoming[i]++;
      }
    }
    const idea = view==='idea' && notes.size ? 1+Math.floor(Date.parse(today)/86400000) : 0;
    const routes = {garden:'projects',orbits:'projects',universe:'themes',tree:'notes',heatmap:'tasks',tide:'tasks',idea:'idea'} as const;
    const suffix = view==='tree' ? '  ·  '+branches.reduce((a,b)=>a+b,0)+' SOURCES' :
      view==='idea' && !idea ? '  ·  NO NOTES YET' :
      view==='universe' && !sizes.length ? '  ·  NO THEMES YET' :
      (view==='garden' || view==='orbits') && !loads.length ? '  ·  NO ACTIVE PROJECTS' : '';
    return { label:views[view].toUpperCase()+suffix, graph:false, route:routes[view],
      shapes:art(view,{projects:loads,themes:sizes,branches,days,upcoming,idea}) };
  }
  const rise = (n:number) => n/(n+3);
  const peaks = phoneHills(projects,visible,config);
  const n = peaks.length;
  const heights = peaks.map(p=>p.tasks.length);
  const x = n > 2 ? Math.round(Math.round(n*.74)*360/n) : 266;
  const y = 73 - Math.round(57*rise(counts[6]));
  if (modern) shapes.push([11,x,y,25],[10,x,y,19]);
  shapes.push([0,x,y,15]);
  const ridge = [2,0,81];
  let last = 81;
  (n ? heights : [0]).forEach((value,i) => {
    const step = 360/(n || 1), mid = (i+.5)*step, bend = step*.22;
    const top = 72 - Math.round(34*rise(value));
    const end = i+1 < n ? Math.max(top,72-Math.round(34*rise(heights[i+1])))+7 : 82;
    ridge.push(mid-step/2+bend,last,mid-bend,top,mid,top,mid+bend,top,mid+step/2-bend,end,mid+step/2,end);
    last = end;
  });
  // Misty layers and individual hairline crests on v4. Keep v3 commands readable.
  const layer = (fill:number, line:number, points:number[]) => {
    shapes.push([fill,...points,360,122,0,122,0,108]);
    if (modern) for (let i=2;i<points.length;i+=6) shapes.push([line,...points.slice(i-2,i+6),1]);
  };
  layer(modern ? 7 : 2,6,ridge.slice(1).map(Math.round));
  layer(3,7,[0,86,80,61,88,107,180,83,268,57,303,95,360,78]);
  layer(modern ? 12 : 1,6,[0,103,84,78,145,116,227,96,301,79,325,101,360,95]);
  return {label: counts[6] ? 'ZEN  ·  '+counts[6]+' DONE TODAY' : 'ZEN  ·  AT YOUR OWN PACE', graph:false, shapes};
}

const isNote = (i: Item) => i.type === 'note' && /^notes\/(?!.*\/\.)[^.].*\.md$/.test(i.path);

// A dated suggestion from the user's agent takes priority. Otherwise rotate
// among relevant notes without transmitting the note identity to the phone.
export function ideaFor(items:Item[],today:string): Item | undefined {
  const visible = items.filter(visibleOnWidget);
  const tasks = visible.filter(t=>t.type==='task' && isTodayTask(t,today));
  const projects = new Set(tasks.map(t=>t.fm.project).filter(Boolean));
  const tags = new Set(tasks.flatMap(t=>Array.isArray(t.fm.tags) ? t.fm.tags : []));
  const older = addDays(today,-14);
  const ranked = visible.filter(isNote).map(note=>{
    const fm = note.fm;
    const score = fm.resurface===today ? 100 :
      (projects.has(fm.project) ? 4 : 0) +
      (Array.isArray(fm.tags) && fm.tags.some(tag=>tags.has(tag)) ? 2 : 0) +
      (isDate(fm.created) && datePart(fm.created)<=older ? 1 : 0);
    return {note,score};
  }).sort((a,b)=>b.score-a.score || a.note.path.localeCompare(b.note.path));
  const best = ranked.filter(x=>x.score===ranked[0].score);
  return best[Math.floor(Date.parse(today)/86400000)%best.length]?.note;
}

function constellation(items: Item[], edges: Edge[], refused:Set<string>, graphPaths?: string[]): Scene {
  const allowed = new Set(items.filter(isNote).map(i=>i.path));
  const nodes = new Map<string,number>();
  const links: number[][] = [];
  const seen = new Set<string>();
  for (const e of edges) {
    if (!e || !allowed.has(e.source) || !allowed.has(e.target) || e.source === e.target) continue;
    const key = pairKey(e.source,e.target);
    if (seen.has(key) || refused.has(key)) continue;
    const ids = [e.source,e.target];
    if (nodes.size + ids.filter(id=>!nodes.has(id)).length > 26) continue;
    seen.add(key);
    for (const id of ids) if (!nodes.has(id)) nodes.set(id,nodes.size);
    links.push([nodes.get(e.source)!,nodes.get(e.target)!,e.kind === 'link' ? 1 : 2]);
    if (links.length === 38) break;
  }
  // Deterministic spring layout keeps the preview and phone in sync.
  const points = Array.from(nodes.values(),i=>[180+Math.cos(i*2.4)*140,54+Math.sin(i*2.4)*40]);
  for (let step=0; step<45; step++) {
    function move(a:number[],b:number[],spring:boolean) {
      const dx=b[0]-a[0], dy=b[1]-a[1], d=Math.max(1,Math.hypot(dx,dy));
      const f=spring ? (d-34)*.09/d : -Math.min(4,110/(d*d))/d;
      a[0]+=dx*f; a[1]+=dy*f; b[0]-=dx*f; b[1]-=dy*f;
    }
    for (const [a,b] of links) move(points[a],points[b],true);
    points.forEach((p,i)=>{
      for(let j=0;j<i;j++) move(p,points[j],false);
      p[0]=Math.max(10,Math.min(350,p[0]));
      p[1]=Math.max(10,Math.min(98,p[1]));
    });
  }
  graphPaths?.push(...nodes.keys());
  const coords = points.map(p=>p.map(Math.round));
  const shapes = links.map(([a,b,c])=>[c,...coords[a],...coords[b]]);
  coords.forEach((p,i)=>{
    const degree=links.filter(([a,b])=>a===i||b===i).length;
    shapes.push([degree>2 ? 0 : degree===2 ? 1 : 4,...p,Math.min(8,3+degree)]);
  });
  return {label:nodes.size ? 'GRAPH  ·  '+nodes.size+' NODES' : 'GRAPH  ·  NO LINKS YET',graph:true,shapes};
}


// The wire format fits twelve full cubic peaks. Never combine unrelated projects.
export function phoneHills(projects: Item[], visible: Item[], config: WidgetSettings) {
  const open=openByProject(visible.filter(t=>/^tasks\/[^/.][^/]*\.md$/.test(t.path) &&
    !config.hidden.includes(slugOf(t.path))));
  return projects.map(project=>({project,tasks:open.get(slugOf(project.path)) ?? []}))
    .sort((a,b)=>b.tasks.length-a.tasks.length).slice(0,12)
    .sort((a,b)=>a.project.path.localeCompare(b.project.path));
}
