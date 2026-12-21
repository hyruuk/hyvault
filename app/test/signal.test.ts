import { expect, it } from 'vitest';
import { GitHub } from '../functions/lib/github';
import { signalForDay } from '../functions/lib/signal';
import { parseFile, patchFile } from '../shared/frontmatter';
import { contentsRes, jsonRes, mockFetch } from './helpers';

const target = {recipient:'assistant', timeZone:'UTC'};
const first = 'a'.repeat(40);
const second = 'b'.repeat(40);

it('reopens one daily signal, preserving the initial cursor and any acknowledgment', () => {
  const d = signalForDay(target, new Date('2030-01-05T05:10Z'));
  expect(d.path).toBe('handoff/20300105-0000-app-to-assistant-dashboard-changes.md');
  const msg = d.content(undefined,first);
  const old = patchFile(msg,{status:'done',ack:'retained'});
  const next = signalForDay(target,new Date('2030-01-05T05:35Z'));
  expect(next.path).toBe(d.path);
  expect(parseFile(next.content(old,second)).fm).toMatchObject({
    ack:'retained',from:'app',to:'assistant',type:'handoff',
    created:'2030-01-05T05:10', updated:'2030-01-05T05:35', status:'open',
    first_parent:first,latest_parent:second,
  });
  expect(() => d.content('unrelated message',second)).toThrow();
  expect(() => signalForDay({recipient:'../other'})).toThrow();
});

it('commits data and signal together, retrying against the actual parent on a ref race', async () => {
  let n = 0;
  const {fn,calls} = mockFetch([c=>{
    if (c.url.includes('/git/ref/heads/')) return jsonRes({object:{sha:n===0 ? first : second}});
    if (c.url.includes('/git/commits/')) return jsonRes({tree:{sha:'base'}});
    if (c.url.endsWith('/git/trees')) return jsonRes({sha:'tree'});
    if (c.url.endsWith('/git/commits')) return jsonRes({sha:'new'});
    if (c.method==='PATCH') return jsonRes({}, n++===0 ? 422 : 200);
  }]);
  const gh = new GitHub('fixture','example/data',fn,target);
  const result = await gh.putFile('tasks/example.md','private title','app: update task','main');
  expect(result.commit).toBe('new');
  const trees = calls.filter(c=>c.url.endsWith('/git/trees')).map(c=>c.body.tree);
  expect(trees).toHaveLength(2);
  expect(trees[1]).toHaveLength(2);
  const signal = trees[1][1];
  expect(signal.path).toMatch(/^handoff\//);
  expect(parseFile(signal.content).fm.latest_parent).toBe(second);
  expect(signal.content).not.toContain('private title');
  expect(signal.content).not.toContain('tasks/example.md');
  expect(calls.some(c=>c.method==='PUT')).toBe(false);
});

it('never posts a signal on a conflicting write', async () => {
  const {fn,calls}=mockFetch([c=>c.url.includes('/git/ref/') ? jsonRes({object:{sha:first}}) :
    c.url.includes('/git/commits/') ? jsonRes({tree:{sha:'base'}}) : contentsRes('tasks/test.md','changed','new')]);
  const gh = new GitHub('fixture','example/data',fn,target);
  await expect(gh.putFile('tasks/test.md','private','app: edit','main','stale')).rejects.toMatchObject({status:409});
  expect(calls.every(c=>c.method==='GET')).toBe(true);
});
