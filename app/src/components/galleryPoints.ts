import { addDays, datePart, isDate } from '../../shared/dates';
import { readingGroups } from '../../shared/reading';
import { ideaFor, scene } from '../../shared/scene';
import { slugOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { defaultWidgetSettings, visibleOnWidget, type View } from '../../shared/widget';
import { fileTitle as fallbackTitle } from '../lib/data';
import type { Knowledge } from '../lib/knowledge';

const fileTitle = (item:Item) => item.type==='note' && typeof item.fm.title==='string' && item.fm.title.trim()
  ? item.fm.title : fallbackTitle(item);

interface Point { x: number; y: number; label: string; links: Item[] }

/** Keep the index of clickable marks in the signed-in page, separate from the phone drawing. */
export function galleryPoints(view: View, items: Item[], today: string, knowledge: Knowledge) {
  const paths: string[] = [];
  const drawing = scene(items, { ...defaultWidgetSettings, view }, today,
    knowledge.graph?.edges, knowledge.refused, knowledge.themes ?? [], true, paths);
  const shapes = drawing?.shapes ?? [];
  const points: Point[] = [];
  const visible = items.filter(visibleOnWidget);
  const notes = new Map(visible.filter(i => i.type === 'note' && /^notes\/(?!.*\/\.)[^.].*\.md$/.test(i.path)).map(i => [i.path, i]));
  const tasks = visible.filter(t => t.type === 'task' && /^tasks\/[^/.][^/]*\.md$/.test(t.path));
  const done = tasks.filter(({fm}) => ['scheduled','done'].includes(String(fm.status)) && isDate(fm.done));
  const note = view === 'idea' ? ideaFor(items,today) : undefined;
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
      (knowledge.themes ?? []).map(t => ({
        label:t.label, links:[...new Set(t.notes)].flatMap(id => notes.get(id) ?? []),
      })).filter(t => t.links.length).sort((a,b) => b.links.length-a.links.length)
        .forEach((t,i) => mark(galaxies[i],t.label+' · '+t.links.length,t.links));
      break;
    }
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
