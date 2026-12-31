import { expect, it } from 'vitest';
import { galleryPoints } from '../src/components/galleryPoints';
import { readKnowledge } from '../src/lib/knowledge';
import type { Item } from '../shared/types';
import type { View } from '../shared/widget';

const today = '2026-04-04';
const item = (path:string, fm:Item['fm']={}):Item => ({path, fm, type:path.split('/')[0].slice(0,-1), body:'', sha:''});
const paper = item('notes/literature/paper.md',{kind:'literature', doi:'example'});
const book = item('notes/literature/book.md',{kind:'literature', reading_type:'book', resurface:today});
const hidden = item('notes/literature/memo.md',{kind:'literature', private:true});
const project = item('projects/b.md',{status:'active', title:'Garden'});
const recent = item('tasks/done.md',{status:'done', done:today, project:'b', title:'One long title '.repeat(30)});
const planned = item('tasks/planned.md',{status:'scheduled', due:today, scheduled:today});
const knowledge = readKnowledge({
  graph:{nodes:[], edges:[book, hidden].map(t=>({source:paper.path,target:t.path,kind:'link'}))},
  themes:{themes:[{id:'one', label:'One', notes:[book.path,hidden.path]}]},
});
const data = (view:View) => galleryPoints(view, [paper,book,hidden,project,item('projects/a.md',{status:'active'}),recent,planned],today,knowledge);

it('keeps task links for each day, including empty days and deduplicated dates',()=>{
  const heat = data('heatmap').points;
  expect(heat).toHaveLength(90);
  expect(heat[89].links).toEqual([recent]);
  expect(data('week').points[6].links).toEqual([recent]);
  const tide = data('tide').points;
  expect(tide).toHaveLength(14);
  expect(tide[0].links).toEqual([planned]);
  expect(tide[1].links).toEqual([]);
});

it('matches projects in the order of the plants and planets',()=>{
  expect(data('garden').points[1].links).toEqual([project,recent]);
  expect(data('orbits').points[0].links).toEqual([project,recent]);
});

it('puts the names of the garden on its plants, not on the soil',()=>{
  const projects = ['a','b','c'].map(name => item('projects/'+name+'.md',{status:'active',title:'Bed '+name}));
  const {points,drawing} = galleryPoints('garden',projects,today,knowledge);
  expect(points.map(p=>p.label.split(' · ')[0])).toEqual(['Bed a','Bed b','Bed c']);
  expect(points.map(p=>p.x)).toEqual([...points.map(p=>p.x)].sort((a,b)=>a-b));
  expect(points.every(p=>p.x>0)).toBe(true);
  // the soil has the same shape as a stem
  expect(drawing!.shapes.filter(s=>s.length===10 && s[2]===89)).toHaveLength(4);
});

it('links only visible notes at the rendered nodes, branches, galaxies and boat',()=>{
  expect(data('tree').points.map(p=>p.links)).toEqual([[paper],[book]]);
  expect(data('graph').points.map(p=>p.links)).toEqual([[paper],[book]]);
  expect(data('universe').points.map(p=>p.links)).toEqual([[book]]);
  expect(data('idea').points.map(p=>p.links)).toEqual([[book]]);
  expect(JSON.stringify(data('graph').drawing)).not.toContain('paper.md');
});

import { widgetPoints } from '../shared/points';
import { defaultWidgetSettings } from '../shared/widget';
import { linkedPoint } from '../src/components/galleryPoints';

it('projects only bounded labels and coordinates without paths, bodies or hidden content',()=>{
  const named = {...paper, fm:{...paper.fm,title:'Title '.repeat(40)},body:'Do not publish'};
  const result = widgetPoints('graph',[named,book,hidden],today,knowledge.graph!.edges,knowledge.refused,[],defaultWidgetSettings);
  expect(result.points).toHaveLength(2);
  expect(result.points[0].label).toHaveLength(100);
  expect(result.points[1].label).toBe('book');
  expect(Object.keys(result.points[0]).sort()).toEqual(['label','x','y']);
  expect(JSON.stringify(result)).not.toMatch(/\.md|literature|memo|Do not publish/);
});

it('matches zen peaks and excludes hidden completions and confidential projects',()=>{
  const items = [project,recent,item('projects/hidden.md',{status:'active',confidential:true})];
  const zen=widgetPoints('zen',items,today,[],new Set(),[],{...defaultWidgetSettings,hidden:['done']});
  expect(zen.points).toEqual([{x:180,y:72,label:'Garden · 0 open'}]);
  const many=Array.from({length:15},(_,i)=>item('projects/p'+i+'.md',{status:'active'}));
  const peaks=widgetPoints('zen',many,today,[],new Set(),[],defaultWidgetSettings).points;
  expect(peaks).toHaveLength(12);
  expect(peaks.map(p=>p.x)).toEqual(Array.from({length:12},(_,i)=>15+i*30));
  expect(peaks[0].label).toBe('p0 · 0 open');
});

it('parses only valid gallery URLs and decimal indexes',()=>{
  expect(linkedPoint('#/today/tree?point=0')).toEqual({view:'tree',point:0});
  expect(linkedPoint('#/today/heatmap?point=89')).toEqual({view:'heatmap',point:89});
  for(const url of ['#/today/zen?point=1&point=2','#/today/tree?point=-1','#/today/tree?point=1e2',
    '#/today/unknown?point=1','#/today/tasks?point=0','#/today/zen?point=']) expect(linkedPoint(url).point).toBe(-1);
});

it('keeps the selected day’s links separate from its comparison count',()=>{
  const earlier=item('tasks/last.md',{status:'done',done:'2026-03-28'});
  const week=galleryPoints('week',[earlier,recent],today,knowledge);
  expect(week.points[6].label).toContain('1 done · 1 a week earlier');
  expect(week.points[6].links).toEqual([recent]);
});
