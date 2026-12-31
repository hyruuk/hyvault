import { expect,it } from 'vitest';
import { widgetData, feed } from '../functions/lib/feed';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { defaultWidgetSettings } from '../shared/widget';
import { readingGroups } from '../shared/reading';
import { gzip,buildTar } from './helpers';

const title = ('Review the abstract and the full manuscript ').repeat(9)+'with feedback';
const file = (path:string, content:string)=>({path:'repo/'+path,content});
const note = (path:string, props:string)=>file('notes/literature/'+path+'.md','---\ntype: note\nkind: literature\ntitle: Secret\n'+props+'\n---\nPrivate body');
const archive = (settings={}) => gzip(buildTar([
  file('tasks/one.md','---\ntype: task\nstatus: today\ntitle: '+title+'\n---\n'),
  file('tasks/two.md','---\ntype: task\nstatus: today\ntitle: Secret\nprivate: true\n---\n'),
  note('one','reading_type: paper'),note('talks/two','tags: [talk, paper]'),
  note('three','tags: [private]'),note('four','"private": true'),
  note('five','tags:\n  - no-widget'),note('six','confidential: true'),
  file(WIDGET_PATH,JSON.stringify({...defaultWidgetSettings,...settings})),
]));
const day = '2026-04-04';

it('v5 always accompanies the complete titles with a switchable stack and keeps note content private',async()=>{
  const bytes = await archive();
  const data = await widgetData(bytes,day,0,true,true);
  expect(data.titles).toEqual([title]);
  expect(data.settings.gallery?.length).toBe(10);
  expect(data.settings.gallery?.find(d=>d.id==='tree')?.label).toContain('2 SOURCES');
  expect(JSON.stringify(data)).not.toMatch(/secret|body|\.md/i);
  const old = await widgetData(bytes,day);
  expect(old.settings.gallery).toBeUndefined();
  expect(old.titles[0].length).toBe(100);
});
it('rotates through only selected views and differentiates v4 and v5 revisions',async()=>{
  const bytes = await archive({rotation:{minutes:20,views:['garden','tree','idea']}});
  const data = await widgetData(bytes,day,1200000,true,true);
  expect(data.settings.gallery?.map(s=>s.id)).toEqual(['tree','idea','garden']);
  const gh={resolveRef:async()=>'b'.repeat(40),tarball:async()=>bytes};
  const get=(query:string)=>feed(new Request('https://example.org/widget?v='+query),gh,'main',5,async()=>{});
  const legacy=await (await get('4')).json();
  const updated=await (await get('5&since='+legacy.revision)).json();
  expect(updated.settings.gallery).toHaveLength(3);
  expect(updated.titles).toEqual([title]);
});
it('groups migrated talks, books, conferences and new explicit types once per source',()=>{
  const make=(name:string, fm={})=>({path:'notes/literature/'+name+'.md',type:'note',sha:'',body:'',fm:{kind:'literature',...fm}});
  const groups=readingGroups([make('talks/example',{tags:['paper','talk']}),make('talks/CONF 2025'),
    make('book',{tags:['book']}),make('talks/lesson',{reading_type:'course'}),make('skip',{kind:'personal'})]);
  expect(groups.map(g=>g.label)).toEqual(['Books','Talks','Conferences','Courses']);
});

it('delivers a stable local cycle and its minute interval to Android 7',async()=>{
  for (const minutes of [1,17,1440]) {
    const bytes=await archive({rotation:{minutes,views:['garden','tree','idea']}});
    const gh={resolveRef:async()=>'b'.repeat(40),tarball:async()=>bytes};
    const result=await feed(new Request('https://example.org/widget?v=7'),gh,'main',7,async()=>{});
    const {settings}=await result.json();
    expect(settings.minutes).toBe(minutes);
    expect(settings.gallery.map((x:{id:string})=>x.id)).toEqual(['garden','tree','idea']);
  }
});
