import { addDays, datePart, isDate } from './dates';
import { readingGroups } from './reading';
import { itemRef, pageRef } from './refs';
import { ideaFor, phoneHills, scene, type Edge } from './scene';
import { isTodayTask, slugOf } from './tasks';
import type { Item } from './types';
import { visibleOnWidget, type View, type WidgetSettings } from './widget';
type Theme = {id?:string; label:string; notes:string[]};
const fileTitle = (item:Item) => typeof item.fm.title==='string' && item.fm.title.trim()
  ? item.fm.title : slugOf(item.path);

interface Point { x: number; y: number; label: string; links: Item[];
  /** what a tap on the phone opens: a file, or a page (`themes/…`) when there are several */
  open?: Item | string }

/** The tasks finished on a day, and those planned for it. */
export function dayTasks(tasks: Item[], date: string) {
  return {
    done: tasks.filter(({fm}) => ['scheduled','done'].includes(String(fm.status)) && isDate(fm.done) && datePart(fm.done)===date),
    planned: tasks.filter(({fm}) => fm.status !== 'done' && fm.status !== 'dropped' &&
      [fm.scheduled,fm.due,fm.status==='waiting' && fm.follow_up].some(d=>isDate(d) && datePart(d)===date)),
  };
}

/** The name of a note on the lines of the bubble that the boat has caught. */
export function bubbleLines(name: string, width = 21, most = 2): string[] {
  const lines = [''];
  for (const word of name.replace(/[\x00-\x20\x7f]+/g,' ').trim().split(' ')) {
    const last = lines[lines.length-1];
    if (!last || (last+' '+word).length <= width) lines[lines.length-1] = (last+' '+word).trim();
    else lines.push(word);
  }
  const cut = lines.length > most;
  return lines.slice(0,most).map((line,i) => {
    const chars = [...line];
    return chars.length > width || (cut && i === most-1) ? chars.slice(0,width-1).join('').trimEnd()+'…' : line;
  });
}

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
  function mark(shape: number[] | undefined, label: string, links: Item[], open: Item | string | undefined = links[0]) {
    if (shape) points.push({x:shape[1],y:shape[2],label,links,open});
  }
  switch (view) {
    case 'idea':
      // the bubble starts at its left end
      if (note) mark(shapes.filter(s => s.length === 27).map(s => [0,(s[1]+s[13])/2,s[2]])[0],fileTitle(note),[note]);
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
      readingGroups(visible).forEach(({id,label,notes},i) => mark(tips[i],label+' · '+notes.length,notes,
        notes.length>1 ? 'notes/reading/'+id : notes[0]));
      break;
    }
    case 'universe': {
      const galaxies = shapes.filter(s => s.length === 6);
      themes.filter(t=>Array.isArray(t?.notes)).map(t => ({
        open:t.id ? 'themes/'+encodeURIComponent(t.id) : undefined,
        label:typeof t.label==='string' && t.label.trim() ? t.label : 'Theme', links:[...new Set(t.notes)].flatMap(id => notes.get(id) ?? []),
      })).filter(t => t.links.length).sort((a,b) => b.links.length-a.links.length)
        .forEach((t,i) => mark(galaxies[i],t.label+' · '+t.links.length,t.links,t.open));
      break;
    }
    case 'zen':
    case 'garden':
    case 'orbits': {
      const garden = view === 'garden';
      // The soil is drawn like a stem, but starts at the left edge.
      const marks = garden ? shapes.filter(s => s.length === 10 && s[2] === 89 && s[1] > 0).map(s => [0,s[1],(s[2]+s[8])/2])
        : shapes.filter(s => s.length === 4 && s[3] >= 2 && (s[0]===1 || s[0]===4));
      const start = addDays(today,-13);
      const projects = visible.filter(i => i.type === 'project' && /^projects\/[^/.][^/]*\.md$/.test(i.path) && i.fm.status === 'active')
        .sort((a,b)=>a.path.localeCompare(b.path)).map(project => {
          const slug = slugOf(project.path);
          const recent = done.filter(t => t.fm.project === slug && datePart(String(t.fm.done))>=start && datePart(String(t.fm.done))<=today);
          const active = tasks.filter(t=>t.fm.project===slug && isTodayTask(t,today));
          return {project, recent, active, score:recent.length+3*active.length};
        });
      if (view === 'zen') {
        const ridge = shapes.find(s=>s.length>10);
        if (!ridge) break;
        phoneHills(projects.map(p=>p.project),visible,config).forEach(({project,tasks},i)=>{
          mark([0,ridge[i*12+7],ridge[i*12+8]],fileTitle(project)+' · '+tasks.length+' open',[project,...tasks]);
        });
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
        const links = dayTasks(tasks,date)[tide ? 'planned' : 'done'];
        const compare = view==='week' ? ' · '+done.filter(t=>datePart(String(t.fm.done))===addDays(date,-7)).length+' a week earlier' : '';
        mark(shape,date+' · '+links.length+(tide ? ' planned' : ' done')+compare,links,
          links.length>1 ? 'days/'+date : links[0]);
      });
      break;
    }
  }
  return {drawing,points,note};
}

/** Explicit projection: no Item objects, paths, note bodies or task titles on the wire. */
export async function widgetPoints(view:View,items:Item[],today:string,edges:Edge[],refused:Set<string>,
    themes:Theme[],config:WidgetSettings) {
  const {drawing,points,note} = scenePoints(view,items,today,edges,refused,themes,config);
  const refs = await Promise.all(points.map(({open})=>!open ? undefined : typeof open==='string' ? pageRef(open) : itemRef(open)));
  return {drawing,refs,bubble:note && bubbleLines(fileTitle(note)),points:points.map(({x,y,label})=>({
    x, y, label:label.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,100).replace(/[\ud800-\udbff]$/,''),
  }))};
}

// A point number only describes the same item on the same vault day and revision.
export async function selectionRevision(head:string,day:string) {
  const input = new TextEncoder().encode('gallery/open-hills/'+head+'/'+day);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',input));
  return [...bytes.slice(0,8)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
