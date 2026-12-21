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

it('links only visible notes at the rendered nodes, branches, galaxies and boat',()=>{
  expect(data('tree').points.map(p=>p.links)).toEqual([[paper],[book]]);
  expect(data('graph').points.map(p=>p.links)).toEqual([[paper],[book]]);
  expect(data('universe').points.map(p=>p.links)).toEqual([[book]]);
  expect(data('idea').points.map(p=>p.links)).toEqual([[book]]);
  expect(JSON.stringify(data('graph').drawing)).not.toContain('paper.md');
});
