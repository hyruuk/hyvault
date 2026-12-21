import { addDays, datePart, isDate } from './dates';
import { pairKey } from './refused';
import { slugOf } from './tasks';
import type { Item } from './types';
import { visibleOnWidget, type WidgetSettings } from './widget';

// A bounded 360 × 108 drawing. Each command starts with a palette index.
// 3 parameters = circle, 4 = line, 2 + 6n = closed cubic path.
export interface Scene { label: string; graph: boolean; shapes: number[][] }
export const palettes = {
  midnight: ['#ffda9d','#eca6b9','#855e79','#49364f','#b8c5ed'],
  paper: ['#ee9d40','#a64762','#d39791','#f1d7bc','#515489'],
  forest: ['#ffe19a','#93deba','#427f78','#23534d','#b0c9fc'],
};
export type Edge = {source:string; target:string; kind:string};
export function scene(items: Item[], config: WidgetSettings, today: string, edges: Edge[] = [], refused = new Set<string>()): Scene | undefined {
  const view = config.view;
  if (!view || view === 'tasks') return;
  const visible = items.filter(visibleOnWidget);
  if (view === 'graph') return constellation(visible, edges, refused);
  const start = addDays(today,-13);
  const done = visible.filter(({type,path,fm}) => type === 'task' && /^tasks\/[^/.][^/]*\.md$/.test(path) &&
    !config.hidden.includes(slugOf(path)) && (fm.status === 'scheduled' || fm.status === 'done') &&
    isDate(fm.done) && datePart(fm.done) >= start && datePart(fm.done) <= today);
  const counts = Array.from({length:7},(_,i) => {
    const day = addDays(today,i-6);
    return done.filter(t => String(t.fm.done).startsWith(day)).length;
  });
  const shapes: number[][] = [];
  if (view === 'week') {
    const peak = Math.max(1,...counts);
    counts.forEach((n,i) => {
      const x = 30 + 50*i, y = 93 - Math.round(75*n/peak);
      shapes.push([3,x,14,x,93],[i === 6 ? 0 : 1,x,y,x,93],[n ? (i === 6 ? 0 : 1) : 2,x,y,n ? 6 : 3]);
    });
    return { label: '7 DAYS  ·  '+counts.reduce((a,b)=>a+b)+' DONE  ·  '+counts[6]+' TODAY', graph:false, shapes };
  }
  const projects = visible.filter(i => i.type === 'project' && /^projects\/[^/.][^/]*\.md$/.test(i.path) && i.fm.status === 'active')
    .sort((a,b)=>a.path.localeCompare(b.path));
  const rise = (n:number) => n/(n+3);
  const n = Math.min(12,projects.length);
  const heights = Array.from({length:n},()=>0);
  projects.forEach((p,i) => {
    heights[Math.floor(i*n/projects.length)] += done.filter(t => t.fm.project === slugOf(p.path)).length;
  });
  const x = n > 2 ? Math.round(Math.round(n*.74)*360/n) : 266;
  const y = 73 - Math.round(57*rise(counts[6]));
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
  shapes.push([...ridge.map(Math.round),360,108,0,108,0,108],
    [3,0,86,80,61,88,107,180,83,268,57,303,95,360,78,360,118,0,118,0,108],
    [1,0,103,84,78,145,116,227,96,301,79,325,101,360,95,360,122,0,122,0,108]);
  return {label: counts[6] ? 'ZEN  ·  '+counts[6]+' DONE TODAY' : 'ZEN  ·  AT YOUR OWN PACE', graph:false, shapes};
}

function constellation(items: Item[], edges: Edge[], refused:Set<string>): Scene {
  const allowed = new Set(items.filter(i => i.type === 'note' && /^notes\/(?!.*\/\.)[^.].*\.md$/.test(i.path)).map(i=>i.path));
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
  const coords = points.map(p=>p.map(Math.round));
  const shapes = links.map(([a,b,c])=>[c,...coords[a],...coords[b]]);
  coords.forEach((p,i)=>{
    const degree=links.filter(([a,b])=>a===i||b===i).length;
    shapes.push([degree>2 ? 0 : degree===2 ? 1 : 4,...p,Math.min(8,3+degree)]);
  });
  return {label:nodes.size ? 'GRAPH  ·  '+nodes.size+' NODES' : 'GRAPH  ·  NO LINKS YET',graph:true,shapes};
}
