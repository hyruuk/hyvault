import { it, expect } from 'vitest';
import { widgetData } from '../functions/widget';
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
