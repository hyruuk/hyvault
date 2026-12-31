import { expect, it } from 'vitest';
import { feed } from '../functions/lib/feed';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { defaultWidgetSettings, parseWidgetSettings } from '../shared/widget';
import { buildTar, gzip } from './helpers';

const file = (path:string, content:string)=>({path:'test/'+path,content});
const note = (path:string, fields:string)=>file(path,'---\ntype: note\nkind: literature\n'+fields+'\n---\nDO NOT SEND BODY');
async function load(v:number,showLabels=true) {
  const a='notes/literature/source.md', b='notes/literature/Field diary.md', p='notes/literature/private.md';
  const archive=await gzip(buildTar([
    file(WIDGET_PATH,JSON.stringify({...defaultWidgetSettings,view:'graph',showLabels})),
    note(a,'title: Tidal meadows'),note(b,'tags: [talk]'),note(p,'title: Unavailable\ntags: [private]'),
    file('knowledge/themes.json',JSON.stringify({themes:[{id:'one',label:'Fieldwork',notes:[a,b]},
      {id:'two',label:'Unavailable',notes:[p]}]})),
    file('knowledge/graph.json', JSON.stringify({nodes:[],edges:[{source:a,target:b},{source:a,target:p}]})),
    file('tasks/complete.md','---\ntype: task\ntitle: Unavailable\nstatus: done\ndone: 2020-04-04\n---\n'),
  ]));
  const result=await feed(new Request('https://example.org/widget?v='+v),
    {resolveRef:async()=>'c'.repeat(40),tarball:async()=>archive},'main',6);
  return await result.json();
}
it('exposes only the selected point metadata to v6',async()=>{
  const payload = await load(6);
  const stack = payload.settings.gallery;
  expect(stack).toHaveLength(10);
  expect(stack[0].id).toBe('graph');
  expect(stack[0].r).toMatch(/^[a-f0-9]{16}$/);
  expect(stack[1].r).toEqual(stack[0].r);
  expect(stack[0].points.map((p:{label:string})=>p.label)).toEqual(['Tidal meadows','Field diary']);
  for (const entry of stack) for (const point of entry.points) {
    expect(Object.keys(point).sort()).toEqual(['label','x','y']);
    expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
  }
  expect(JSON.stringify(payload)).toContain('Fieldwork');
  expect(JSON.stringify(payload)).not.toMatch(/Unavailable|DO NOT SEND|\.md|literature\/|first_parent/);
  const old=await load(5);
  expect(old.revision).not.toEqual(payload.revision);
  expect(JSON.stringify(old)).not.toMatch(/Tidal meadows|Field diary|Fieldwork|"points"/);
});
it('allows anonymous numbered hints and rejects invalid settings',async()=>{
  const data = await load(6,false);
  expect(data.settings.gallery[0].points[0].label).toBe('Nodes graph · 1');
  expect(JSON.stringify(data)).not.toMatch(/Tidal meadows|Field diary|Fieldwork/);
  expect(()=>parseWidgetSettings({...defaultWidgetSettings,showLabels:'false'})).toThrow();
});
