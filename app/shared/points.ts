import { addDays, datePart, isDate } from './dates';
import { readingGroups } from './reading';
import { ideaFor, scene, type Edge } from './scene';
import { slugOf } from './tasks';
import type { Item } from './types';
import { visibleOnWidget, type View, type WidgetSettings } from './widget';
type Theme = {label:string; notes:string[]};
const fileTitle = (item:Item) => typeof item.fm.title==='string' && item.fm.title.trim()
  ? item.fm.title : slugOf(item.path);

interface Point { x: number; y: number; label: string; links: Item[] }

/** Dashboard-only links remain outside the serialized drawing. */
export function scenePoints(view: View, items: Item[], today: string, edges: Edge[], refused: Set<string>,
    themes: Theme[], config: WidgetSettings) {
  const paths: string[] = [];
  const visible = items.filter(item => visibleOnWidget(item) &&
    (item.type !== 'task' || !config.hidden.includes(slugOf(item.path))));
  const drawing = scene(visible,{...config,view},today,edges,refused,themes,true,paths);
  const shapes = drawing?.shapes ?? [];
  const points: Point[] = [];
  const notes = new Map(visible.filter(i => i.type === 'note' && /^notes\/(?!.*\/\.)[^.].*\.md$/.test(i.path)).map(i => [i.path, i]));
  const tasks = visible.filter(t => t.type === 'task' && /^tasks\/[^/.][^/]*\.md$/.test(t.path));
  const done = tasks.filter(({fm}) => ['scheduled','done'].includes(String(fm.status)) && isDate(fm.done));
  const note = view === 'idea' ? ideaFor(visible,today) : undefined;
  function mark(shape: number[] | undefined, label: string, links: Item[]) {
    if (shape) points.push({x:shape[1],y:shape[2],label,links});
  }
  switch (view) {
    case 'idea':
      if (note) mark(shapes.find(s => s.length === 6),fileTitle(note),[note]);
      break;
    case 'graph': {
      const dots = shapes.filter(s => s.length === 4);
      paths.forEach((path,i) => {
        const node = notes.get(path);
        if (node) mark(dots[i], fileTitle(node), [node]);
      });
      break;
    }
    case 'tree': {
      const tips = shapes.filter(s => s.length === 4 && s[0] === 0).slice(1);
      readingGroups(visible).forEach(({label,notes},i) => mark(tips[i],label+' · '+notes.length,notes));
      break;
    }
    case 'universe': {
      const galaxies = shapes.filter(s => s.length === 6);
      themes.filter(t=>Array.isArray(t?.notes)).map(t => ({
        label:typeof t.label==='string' && t.label.trim() ? t.label : 'Theme', links:[...new Set(t.notes)].flatMap(id => notes.get(id) ?? []),
      })).filter(t => t.links.length).sort((a,b) => b.links.length-a.links.length)
        .forEach((t,i) => mark(galaxies[i],t.label+' · '+t.links.length,t.links));
      break;
    }
    case 'zen':
    case 'garden':
    case 'orbits': {
      const garden = view === 'garden';
      const marks = garden ? shapes.filter(s => s.length === 10 && s[2] === 89).map(s => [0,s[1],(s[2]+s[8])/2])
        : shapes.filter(s => s.length === 4 && s[3] >= 2 && (s[0]===1 || s[0]===4));
      const start = addDays(today,-13);
      const projects = visible.filter(i => i.type === 'project' && /^projects\/[^/.][^/]*\.md$/.test(i.path) && i.fm.status === 'active')
        .sort((a,b)=>a.path.localeCompare(b.path)).map(project => {
          const slug = slugOf(project.path);
          const recent = done.filter(t => t.fm.project === slug && datePart(String(t.fm.done))>=start && datePart(String(t.fm.done))<=today);
          const active = tasks.filter(t=>t.fm.project===slug && t.fm.status==='today');
          return {project, recent, active, score:recent.length+3*active.length};
        });
      if (view === 'zen') {
        // The small landscape folds adjacent projects into at most twelve peaks.
        const n = Math.min(12,projects.length);
        const ridge = shapes.find(s=>s.length>10);
        if (!ridge) break;
        for (let i=0;i<n;i++) {
          const bucket = projects.slice(Math.ceil(i*projects.length/n), Math.ceil((i+1)*projects.length/n));
          const count = bucket.reduce((sum,p)=>sum+p.recent.length,0);
          mark([0,ridge[i*12+7],ridge[i*12+8]],bucket.map(p=>fileTitle(p.project)).join(' · ')+' · '+count+' done in 14 days',
            bucket.flatMap(p=>[p.project,...p.recent]));
        }
        break;
      }
      if (!garden) projects.sort((a,b) => b.score-a.score);
      projects.forEach(({project,active,recent},i) => mark(marks[i],fileTitle(project)+' · '+recent.length+' done in 14 days'+
        (garden ? '' : ' · '+active.length+' today'), [project,...(garden ? [] : active),...recent]));
      break;
    }
    case 'week':
    case 'tide':
    case 'heatmap': {
      const tide = view === 'tide';
      const marks = shapes.filter(s => s.length === 4 && (tide ? s[3]<=2 : s[0]<10));
      marks.forEach((shape,i)=>{
        const date = addDays(today,tide ? i : i-marks.length+1);
        const links = tide ? tasks.filter(({fm}) => fm.status !== 'done' && fm.status !== 'dropped' &&
          [fm.scheduled,fm.due,fm.status==='waiting' && fm.follow_up].some(d=>isDate(d) && datePart(d)===date))
          : done.filter(t=>datePart(String(t.fm.done))===date);
        mark(shape,date+' · '+links.length+(tide ? ' planned' : ' done'),links);
      });
      break;
    }
  }
  return {drawing,points,note};
}

/** Explicit projection: no Item objects, paths, note bodies or task titles on the wire. */
export function widgetPoints(view:View,items:Item[],today:string,edges:Edge[],refused:Set<string>,
    themes:Theme[],config:WidgetSettings) {
  const {drawing,points} = scenePoints(view,items,today,edges,refused,themes,config);
  return {drawing,points:points.map(({x,y,label})=>({
    x, y, label:label.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,100).replace(/[\ud800-\udbff]$/,''),
  }))};
}

// A point number only describes the same item on the same vault day and revision.
export async function selectionRevision(head:string,day:string) {
  const input = new TextEncoder().encode('gallery/'+head+'/'+day);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',input));
  return [...bytes.slice(0,8)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
