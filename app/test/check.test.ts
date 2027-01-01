import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkTask } from '../functions/lib/check';
import { feed } from '../functions/lib/feed';
import { GitHub } from '../functions/lib/github';
import { fail } from '../functions/lib/http';
import { gitBlobSha } from '../functions/lib/bytes';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { parseFile } from '../shared/frontmatter';
import { findRef, itemRef, LINE, REF } from '../shared/refs';
import { countSteps, setStep } from '../shared/steps';
import { defaultWidgetSettings } from '../shared/widget';
import { openRef } from '../src/components/StickyLink';
import { buildTar, contentsRes, gzip, jsonRes, mockFetch } from './helpers';

const day = '2030-05-14';
const head = 'd'.repeat(40);
const task = (fields: string) => `---\ntype: task\n${fields}\n---\nSECRET BODY\n`;
const ref = (slug: string) => itemRef({ path: `tasks/${slug}.md`, type: 'task' });
const NOTE = `<!-- for
the phone -->
- [Seeds](../tasks/seeds.md) before Friday
- [Water](../tasks/water.md) the pots
- [Bees](../notes/fleeting/Bees.md) joins
  your task on pots
- [ ] The tide is low on Sunday
`;
const vault: Record<string, string> = {
  'tasks/seeds.md': task('title: Order seeds\nstatus: today\npicked: 2030-05-14'),
  'tasks/water.md': task('title: Water\nstatus: open\nrecurrence: daily'),
  'tasks/pots.md': task('title: Clean pots\nstatus: open\npriority: high'),
  'tasks/finished.md': task('title: Finished\nstatus: done\ndone: 2030-05-13'),
  'tasks/later.md': task('title: Later\nstatus: scheduled\nscheduled: 2030-05-15\ndone: 2030-05-14\nrecurrence: daily'),
  'tasks/private.md': task('title: Hush\nstatus: open\nprivate: true'),
  'notes/fleeting/Bees.md': '---\ntype: note\n---\nSECRET BODY\n',
  'briefs/20300513-sticky.md': `---\ntype: brief\nkind: sticky\ndate: 2030-05-13\n---\n${NOTE}`,
  [WIDGET_PATH]: JSON.stringify({ ...defaultWidgetSettings, sticky: true }),
};
const archive = await gzip(buildTar(Object.entries(vault).map(([path, content]) => ({ path: 'repo/' + path, content }))));
const blobs = Object.fromEntries(await Promise.all(Object.entries(vault).map(async ([path, text]) => [path, await gitBlobSha(text)])));
afterEach(() => { vi.useRealTimers(); });

async function post(body: unknown, { changed = false, at = day + 'T12:00:00Z', type = 'application/json' } = {}) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(at) });
  const { fn, calls } = mockFetch([({ method, url }) => {
    if (url.endsWith('/commits/main')) return new Response(head);
    if (url.includes('/tarball/')) return new Response(null, { status: 302, headers: { Location: 'https://codeload.github.com/x' } });
    if (url.startsWith('https://codeload.github.com')) return new Response(archive as BodyInit);
    if (url.includes('/git/ref/heads/')) return jsonRes({ object: { sha: head } });
    if (url.includes('/git/commits/')) return jsonRes({ tree: { sha: 'base' } });
    if (url.endsWith('/git/trees')) return jsonRes({ sha: 'tree' });
    if (url.endsWith('/git/commits')) return jsonRes({ sha: 'new' });
    if (method === 'PATCH') return jsonRes({});
    const file = decodeURIComponent(url.match(/\/contents\/(.+)\?/)?.[1] ?? '');
    if (vault[file]) return contentsRes(file, vault[file], changed ? 'other' : blobs[file]);
  }]);
  const res = await checkTask(new Request('https://app.invalid/widget', { method: 'POST', headers: { 'Content-Type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) }), new GitHub('fixture', 'demo/data', fn), 'main', 'UTC').catch(fail);
  const written = calls.find((c) => c.url.endsWith('/git/trees'))?.body.tree;
  return { status: res.status, text: await res.text(), written, message: calls.find((c) => c.url.endsWith('/git/commits') && c.method === 'POST')?.body.message };
}
describe('a box ticked on the phone', () => {
  it('finishes the task, and only changes its status', async () => {
    const out = await post({ id: await ref('seeds'), day });
    expect(out.status).toBe(200);
    expect(out.message).toBe('app: done task "Order seeds"');
    expect(out.written).toHaveLength(1);
    expect(out.written[0].path).toBe('tasks/seeds.md');
    const { fm, body } = parseFile(out.written[0].content);
    expect(fm).toMatchObject({ title: 'Order seeds', status: 'done', done: day });
    expect(body).toContain('SECRET BODY');
    expect(out.text).toBe('{"done":true}');
  });

  it('keeps the day of the tick when it arrives later, and moves a recurring task on', async () => {
    const out = await post({ id: await ref('water'), day }, { at: '2030-05-15T07:00:00Z' });
    expect(parseFile(out.written[0].content).fm).toMatchObject({ status: 'scheduled', done: day, scheduled: '2030-05-15' });
    // a wrong clock does not date the task in the future or far behind
    for (const wrong of ['2030-06-01', '2029-01-01'])
      expect(parseFile((await post({ id: await ref('seeds'), day: wrong })).written[0].content).fm.done).toBe(day);
  });

  it('counts once when it is sent twice', async () => {
    for (const slug of ['finished', 'later']) {
      const out = await post({ id: await ref(slug), day });
      expect(out.status).toBe(200);
      expect(out.written).toBeUndefined();
    }
  });

  it('reaches nothing that the widget does not show', async () => {
    const note = await itemRef({ path: 'notes/fleeting/Bees.md', type: 'note' });
    for (const [id, status] of [[await ref('private'), 404], [await ref('missing'), 404], [note, 400], ['t' + note.slice(1), 404],
      ['tasks/seeds.md', 400], ['', 400], [null, 400]] as const) {
      const out = await post({ id, day });
      expect([out.status, out.written], String(id)).toEqual([status, undefined]);
      expect(out.text).not.toContain('Hush');
    }
    for (const body of ['{', 'null', { id: await ref('seeds') }, { id: await ref('seeds'), day: '2030-02-31' }]) expect((await post(body)).status).toBe(400);
    expect((await post({ id: await ref('seeds'), day }, { type: 'text/plain' })).status).toBe(400);
  });

  it('asks the phone to try again when the file changes meanwhile', async () => {
    expect((await post({ id: await ref('seeds'), day }, { changed: true })).status).toBe(409);
  });
});

describe('a line of the note put away on the phone', () => {
  const listed = async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(day + 'T12:00:00Z') });
    const gh = { resolveRef: async () => head, tarball: async () => archive };
    const res = await feed(new Request('https://example.org/widget?v=7&sticky=1&check=1'), gh, 'main', 11, async () => {}, 'UTC');
    return (await res.json()).settings.sticky.groups[0];
  };

  it('is one that holds no task', async () => {
    const { label, lines, refs, read } = await listed();
    expect([label, lines]).toEqual(['Reminders', ['Water the pots', 'Bees joins your task on pots', 'The tide is low on Sunday']]);
    expect(refs).toEqual([await ref('water'), await itemRef({ path: 'notes/fleeting/Bees.md', type: 'note' }), '']);
    expect(read).toEqual(['', expect.stringMatching(LINE), expect.stringMatching(LINE)]);
  });

  it('is ticked where it was written, and nothing else changes', async () => {
    const { read } = await listed();
    for (const [id, from, to] of [[read[1], '- [Bees]', '- [x] [Bees]'], [read[2], '- [ ] The tide', '- [x] The tide']]) {
      const out = await post({ id, day });
      expect([out.status, out.message]).toEqual([200, 'app: read a reminder']);
      expect(out.written).toMatchObject([{ path: 'briefs/20300513-sticky.md', content: vault['briefs/20300513-sticky.md'].replace(from, to) }]);
    }
  });

  it('is left alone when the note has changed or is over', async () => {
    const { read } = await listed();
    expect(await post({ id: 'l' + '0'.repeat(16), day })).toMatchObject({ status: 404, written: undefined });
    expect(await post({ id: read[1], day }, { at: '2030-05-15T12:00:00Z' })).toMatchObject({ status: 404, written: undefined });
    expect((await post({ id: read[1], day }, { changed: true })).status).toBe(409);
  });
});

describe('references', () => {
  const gh = { resolveRef: async () => head, tarball: async () => archive };
  const get = async (query: string) => (await feed(new Request('https://example.org/widget?' + query), gh, 'main', 11, async () => {}, 'UTC')).json();

  it('come with each line for version 11 only', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(day + 'T12:00:00Z') });
    const data = await get('v=7&sticky=1&check=1');
    expect(data.titles).toEqual(['Order seeds']);
    expect(data.settings.refs).toEqual([await ref('seeds')]);
    expect(data.settings.sticky.groups.slice(1)).toEqual([{ label: 'Matters', lines: ['Clean pots'], refs: [await ref('pots')], read: [''] }]);
    expect(JSON.stringify(data)).not.toMatch(/\.md|SECRET|Hush|tasks\//);
    for (const query of ['v=7&sticky=1', 'v=7', 'v=7&check=1', 'v=5']) expect(JSON.stringify(await get(query)), query).not.toContain('"refs"');
    expect(data.revision).not.toBe((await get('v=7&sticky=1')).revision);
  });

  it('are found again in the dashboard', async () => {
    const items = [{ path: 'notes/a.md', type: 'note' }, { path: 'tasks/a.md', type: 'task' }];
    for (const item of items) {
      expect(await itemRef(item)).toMatch(REF);
      expect(await findRef(items, await itemRef(item))).toBe(item);
    }
    expect(await findRef(items, 'nope')).toBeUndefined();
    expect(openRef('#/today/open?id=t123')).toBe('t123');
    expect(openRef('#/today/open')).toBe('');
    expect(openRef('#/today/zen?id=t123')).toBeUndefined();
  });
});

describe('steps in a task', () => {
  const body = 'Why.\n\n## Steps\n- [ ] Measure\n  - [x] Find the tape\n1. [ ] Order\n```\n- [ ] not a step\n```\n> - [ ] Quoted\n- [ ]\n- [link] no\n';
  it('ticks one line and leaves the rest', () => {
    expect(countSteps(body)).toBe(4);
    expect(setStep(body, 0, true)).toBe(body.replace('- [ ] Measure', '- [x] Measure'));
    expect(setStep(body, 1, false)).toBe(body.replace('[x] Find', '[ ] Find'));
    expect(setStep(body, 3, true)).toBe(body.replace('> - [ ]', '> - [x]'));
    expect(setStep(body, 4, true)).toBeUndefined();
  });
});
