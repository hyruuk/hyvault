import { it, expect } from 'vitest';
import { widgetData } from '../functions/lib/feed';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { defaultWidgetSettings, parseWidgetSettings } from '../shared/widget';
import { buildTar, gzip } from './helpers';

const file = (path:string, content:string) => ({path:'repo/'+path,content});
const item = (path:string, fields:string) => file(path,'---\ntype: '+path.split('/')[0].slice(0,-1)+'\ntitle: Secret\n'+fields+'\n---\nsecret');
const draw = async (view:string, files:ReturnType<typeof file>[], day='2026-04-04') =>
  (await widgetData(await gzip(buildTar([...files,file(WIDGET_PATH,JSON.stringify({...defaultWidgetSettings,view,hidden:['hide']}))])),day)).settings.drawing!;
it('limits the view to the registry',()=>{
  for (const view of [null,'constructor','remote',[]]) expect(()=>parseWidgetSettings({...defaultWidgetSettings,view})).toThrow();
});
it('rolls progress across midnight and filters hidden and private completions',async()=>{
  const done='status: done\ndone: 2026-04-04\nproject: garden';
  const files=[item('projects/garden.md','status: active'),item('tasks/ok.md',done),
    item('tasks/hide.md',done),item('tasks/redacted.md',done+'\nprivate: true'),
    item('tasks/older.md','status: scheduled\ndone: 2026-03-29')];
  const zen=await draw('zen',files);
  expect(zen.label).toContain('1 DONE');
  expect(zen.shapes[0][2]).toBeLessThan((await draw('zen',files,'2026-04-05')).shapes[0][2]);
  expect((await draw('week',files)).label).toContain('2 DONE');
  expect((await draw('week',files,'2026-04-05')).label).toContain('1 DONE');
  expect(JSON.stringify(zen)).not.toMatch(/secret|garden|hide/i);
});
it('draws only anonymous, eligible, non-refused connections',async()=>{
  const ids=['a','b','c','d','missing'].map(x=>'notes/'+x+'.md');
  const graph=await draw('graph',[...ids.slice(0,4).map((id,i)=>item(id,i===2?'tags: [no-widget]':'')),
    file('knowledge/graph.json', JSON.stringify({edges:ids.map(target=>({source:ids[0],target}))})),
    file('knowledge/refused.json',JSON.stringify({pairs:[[ids[3],ids[0]]]}))]);
  expect(graph.shapes).toHaveLength(3);
  expect(JSON.stringify(graph)).not.toMatch(/secret|notes|\.md/i);
  expect((await draw('graph',[])).shapes).toEqual([]);
});
it('bounds dense graphs to fit Android even with three escaped titles',async()=>{
  const ids=Array.from({length:50},(_,i)=>'notes/'+i+'.md');
  const edges=ids.flatMap(source=>ids.map(target=>({source,target})));
  const graph=await draw('graph',[...ids.map(id=>item(id,'')), file('knowledge/graph.json',JSON.stringify({edges}))]);
  expect(graph.shapes.length).toBeLessThanOrEqual(64);
  expect(JSON.stringify(graph).length + 1800 + 300).toBeLessThan(4096);
});

import { activeView, views, type View } from '../shared/widget';
import { art, type ArtData } from '../shared/art';
import { ideaFor } from '../shared/scene';
import type { Item } from '../shared/types';

it('cycles selected views across clock slots and rejects unsafe or incomplete cycles',async()=>{
  const rotation = {minutes:20,views:['garden','idea']};
  const config = parseWidgetSettings({...defaultWidgetSettings,view:'garden',rotation});
  expect([0,1,2].map(n=>activeView(config,n*1200000))).toEqual(['garden','idea','garden']);
  for (const r of [null,{}, ...[0,1.5,1441].map(minutes=>({minutes,views:rotation.views})), ...[['zen'],['idea','idea'],['tasks','unknown']].map(views=>({views,minutes:20}))]) {
    expect(()=>parseWidgetSettings({...config,rotation:r})).toThrow();
  }
  const bytes = await gzip(buildTar([file(WIDGET_PATH,JSON.stringify(config))]));
  expect((await widgetData(bytes,'2026-04-04',1200000)).settings.drawing?.route).toBe('idea');
  expect((await widgetData(bytes,'2026-04-04',1200000,false)).settings.drawing).toBeUndefined();
});

it('keeps new views anonymous and filters hidden, private and confidential data',async()=>{
  const base=[item('projects/plot.md','status: active'),item('notes/one.md','kind: note'),
    item('tasks/done.md','status: done\ndone: 2026-04-04\nproject: plot'),
    file('knowledge/themes.json',JSON.stringify({themes:[{id:'secret',notes:['notes/one.md','notes/two.md']}]}))];
  const excluded=[item('tasks/hide.md','status: done\ndone: 2026-04-04\nproject: plot'),
    item('tasks/due.md','status: scheduled\nscheduled: 2026-04-05\nprivate: true'),
    item('projects/redacted.md','status: active\nconfidential: true'),
    item('notes/two.md','tags: [no-widget]')];
  for (const view of Object.keys(views).filter(id=>id!=='tasks')) {
    const drawing=await draw(view,[...base,...excluded]);
    expect(drawing).toEqual(await draw(view,base));
    expect(JSON.stringify(drawing)).not.toMatch(/secret|plot|\.md|redacted/i);
  }
});

it('bounds all drawing commands for the phone at maximum density',()=>{
  const many=Array(90).fill(100);
  const data:ArtData={projects:many,themes:many,days:many,upcoming:many,idea:42,branches:many};
  for (const view of Object.keys(views) as View[]) {
    if (view==='tasks'||view==='zen'||view==='graph'||view==='week') continue;
    const shapes=art(view,data);
    expect(shapes.length).toBeGreaterThan(0);
    expect(shapes.length).toBeLessThanOrEqual(200);
    expect(JSON.stringify(shapes).length+2200).toBeLessThan(16384);
    for (const s of shapes) {
      expect(s[0]>=0 && s[0]<15 && s.every(n=>Number.isFinite(n) && Math.abs(n)<=720)).toBe(true);
      expect([4,5,6].includes(s.length) || (s.length===10 && s[9]===1) ||
        (s.length<=160 && (s.length-3)%6===0)).toBe(true);
    }
  }
});

it('prefers a dated suggestion, otherwise a relevant note and never a private one',()=>{
  const make=(path:string,fm:Item['fm']):Item=>({path,type:path.startsWith('notes')?'note':'task',fm,body:'',sha:''});
  const day='2026-04-04';
  const base=[make('tasks/a.md',{status:'today',project:'garden'}),make('notes/b.md',{project:'garden'}),
    make('notes/c.md',{resurface:day,private:true}),make('notes/d.md',{})];
  expect(ideaFor(base,day)?.path).toBe('notes/b.md');
  expect(ideaFor([...base,make('notes/e.md',{resurface:day})],day)?.path).toBe('notes/e.md');
  expect(ideaFor([],day)).toBeUndefined();
});

it('uses thin crest strokes only on compatible widget versions',async()=>{
  const bytes=await gzip(buildTar([file(WIDGET_PATH,JSON.stringify({...defaultWidgetSettings,view:'zen'}))]));
  const zen=async (modern:boolean)=>(await widgetData(bytes,'2026-04-04',0,modern)).settings.drawing!;
  expect((await zen(true)).shapes.some(s=>s.length===10)).toBe(true);
  expect((await zen(false)).shapes.every(s=>s[0]<5 && (s.length===4 || (s.length-3)%6===0))).toBe(true);
});

it('counts scheduled tasks once per day and ignores dropped work',async()=>{
  const tide=await draw('tide',[item('tasks/one.md','status: scheduled\nscheduled: 2026-04-04\ndue: 2026-04-04'),
    item('tasks/two.md','status: dropped\ndue: 2026-04-05')]);
  const single=await draw('tide',[item('tasks/one.md','status: scheduled\ndue: 2026-04-04')]);
  expect(tide).toEqual(single);
  expect(tide).not.toEqual(await draw('tide',[]));
});

it('counts unscheduled open work in phone hills, excluding hidden or finished tasks',async()=>{
  const files=[item('projects/shore.md','status: active'), item('tasks/a.md','status: open\nproject: shore')];
  const hill=await draw('zen',files);
  const more=await draw('zen',[...files,item('tasks/b.md','status: waiting\nproject: shore')]);
  const filtered=await draw('zen',[...files,item('tasks/hide.md','status: open\nproject: shore'),
    item('tasks/end.md','status: done\nproject: shore'),item('tasks/secret.md','status: today\nproject: shore\nprivate: true')]);
  const y=(s:typeof hill)=>s.shapes.find(p=>p.length>10)![8];
  expect(y(more)).toBeLessThan(y(hill));
  expect(y(filtered)).toBe(y(hill));
});

it('keeps the largest animated wake entirely below the waterline on both sides',()=>{
  for (const idea of [42,150]) {
    const s=art('idea',{projects:[],themes:[],days:[],upcoming:[],branches:[],idea});
    const hull=s.find(row=>row.length===15)!;
    const bottom=(hull[2]+3*hull[10]+3*hull[12]+hull[14])/8;
    expect(bottom).toBe(86.75);
    // the first ring is the small bubble at the end of the line
    const [bubble,...wakes]=s.filter(row=>row.length===6);
    expect(Math.abs(bubble[1]-hull[1]-27)).toBe(127);
    expect(wakes.length).toBe(2);
    for(const [,x,y] of wakes) {
      expect(x).toBe(hull[1]+27);
      expect(Math.abs(y-bottom)).toBeLessThan(.5);
      expect(y-9*1.22).toBeGreaterThan(73);
    }
  }
});

it('compares adjacent weeks on a shared scale without exposing hidden tasks',async()=>{
  const week=await draw('week',[
    item('tasks/a.md','status: done\ndone: 2026-04-04'),
    item('tasks/b.md','status: done\ndone: 2026-03-28'),
    item('tasks/c.md','status: done\ndone: 2026-03-28'),
    item('tasks/hide.md','status: done\ndone: 2026-03-28'),
    item('tasks/old.md','status: done\ndone: 2026-03-21')]);
  expect(week.label).toContain('1 DONE  ·  2 PREVIOUS');
  expect(week.shapes.at(-2)![2]).toBeLessThan(week.shapes.at(-1)![2]);
  expect(week.shapes.filter(row=>row.length===4)).toHaveLength(7);
});
