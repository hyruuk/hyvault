import { expect, it } from 'vitest';
import { feed } from '../functions/lib/feed';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { phoneSettings } from '../shared/phone';
import { itemRef } from '../shared/refs';
import { defaultWidgetSettings } from '../shared/widget';
import { buildTar, gzip } from './helpers';

const task = (name: string, fields = 'status: today') => ({ path: `repo/tasks/${name}.md`, content: `---\ntype: task\ntitle: ${name.toUpperCase()}\n${fields}\n---\n` });
const project = { path: 'repo/projects/garden.md', content: '---\ntype: project\ntitle: Garden\nstatus: active\n---\n' };
const saved = { ...defaultWidgetSettings, theme: 'paper', layout: 'compact', limit: 2, sticky: true, rotation: { minutes: 20, views: ['garden', 'tree'] }, hidden: ['alpha'] };
const files = [task('alpha'), task('beta'), task('gamma'), task('delta'), task('soon', 'status: open\ndue: 2020-01-01'), task('secret', 'status: today\nprivate: true'), project];
const ref = (name: string) => itemRef({ path: `tasks/${name}.md`, type: 'task' });

async function get(query: string, settings: object | null = saved) {
  const bytes = await gzip(buildTar([...files, ...(settings ? [{ path: 'repo/' + WIDGET_PATH, content: JSON.stringify(settings) }] : [])]));
  const gh = { resolveRef: async () => 'a'.repeat(40), tarball: async () => bytes };
  const res = await feed(new Request('https://example.org/widget?v=7&sticky=1&check=1' + query), gh, 'main', 12, async () => {});
  return { status: res.status, data: res.status === 200 ? await res.json() : null };
}

it('gives a new phone the settings once chosen on the dashboard, then leaves them to the phone', async () => {
  const first = (await get('&own=1')).data;
  expect(first.settings.first).toEqual({ theme: 'light', compact: true, limit: 2, notes: true, names: true, minutes: 20, views: ['garden', 'tree'] });
  expect(first.titles).toEqual(['BETA', 'DELTA']);
  expect((await get('&own=1', null)).data.settings.first).toMatchObject({ theme: 'dark', limit: 3, notes: true, minutes: 0, views: [] });

  const mine = (await get('&own=1&limit=3&notes=0&names=1&hide=')).data;
  expect(mine.settings.first).toBeUndefined();
  expect(mine.settings.sticky).toBeUndefined();
  expect(mine.titles).toEqual(['ALPHA', 'BETA', 'DELTA']);
});

it('sends every picture, whatever the old rotation, and no more to an older app', async () => {
  const mine = (await get('&own=1&limit=1&notes=1&names=0')).data;
  expect(mine.settings.gallery).toHaveLength(10);
  expect(mine.settings.sticky.groups[0].lines[0]).toContain('SOON');
  expect(JSON.stringify(mine.settings.gallery)).not.toContain('Garden ·');
  const older = (await get('')).data;
  expect(older.settings.gallery.map((s: { id: string }) => s.id)).toEqual(['garden', 'tree']);
  expect(older.settings).toMatchObject({ theme: 'paper', minutes: 20 });
  expect(older.settings.first).toBeUndefined();
});

it('keeps the tasks hidden on this phone out of it, by reference, and private ones always', async () => {
  const mine = (await get(`&own=1&limit=3&notes=1&names=1&hide=${await ref('beta')},${await ref('soon')}`)).data;
  expect(mine.titles).toEqual(['ALPHA', 'DELTA', 'GAMMA']);
  expect(mine.settings.sticky).toBeUndefined();
  expect(JSON.stringify(mine)).not.toContain('SECRET');
});

it('makes a new revision when a setting changes, and refuses what it cannot read', async () => {
  const one = (await get('&own=1&limit=3&notes=1&names=1')).data.revision;
  expect((await get('&own=1&limit=2&notes=1&names=1')).data.revision).not.toBe(one);
  expect((await get('&own=1&limit=3&notes=1&names=1&since=' + one)).status).toBe(204);
  for (const bad of ['limit=0&notes=1&names=1', 'limit=11&notes=1&names=1', 'limit=3.5&notes=1&names=1', 'limit=3&notes=yes&names=1', 'limit=3&notes=1', 'limit=3&notes=1&names=1&hide=beta', 'limit=3&notes=1&names=1&hide=n' + '0'.repeat(16)]) {
    expect((await get('&own=1&' + bad)).status, bad).toBe(400);
    expect(phoneSettings(new URLSearchParams(bad))).toBeNull();
  }
});

it('shows up to ten tasks, and lets each mark open something without naming a file', async () => {
  const many = Array.from({ length: 12 }, (_, i) => task('t' + String(i).padStart(2, '0')));
  const bytes = await gzip(buildTar([...many, project, { path: 'repo/notes/fleeting/Low tide.md', content: '---\ntype: note\nkind: fleeting\n---\nBODY' }]));
  const gh = { resolveRef: async () => 'b'.repeat(40), tarball: async () => bytes };
  const ask = async (query: string) => (await feed(new Request('https://example.org/widget?v=7&sticky=1&check=1&own=1' + query), gh, 'main', 12, async () => {})).json();
  const mine = await ask('&limit=10&notes=1&names=1');
  expect(mine.titles).toHaveLength(10);
  const picture = (data: typeof mine, id: string) => data.settings.gallery.find((s: { id: string }) => s.id === id);
  expect(picture(mine, 'idea').bubble).toEqual(['Low tide']);
  expect(picture(mine, 'idea').points[0].ref).toBe(await itemRef({ path: 'notes/fleeting/Low tide.md', type: 'note' }));
  expect(picture(mine, 'garden').points[0].ref).toBe(await itemRef({ path: 'projects/garden.md', type: 'project' }));
  const quiet = await ask('&limit=1&notes=1&names=0');
  expect(picture(quiet, 'idea').bubble).toBeUndefined();
  expect(picture(quiet, 'idea').points[0].ref).toBeTruthy();
  expect(JSON.stringify(quiet)).not.toMatch(/Low tide|\.md|BODY/);
});

it('says what the assistant did last, and keeps quiet about what stays off the widget', async () => {
  const bytes = await gzip(buildTar([...files, { path: 'repo/notes/fleeting/Low tide.md', content: '---\ntype: note\n---\n' }]));
  type Changed = { path: string; kind: 'edited' | 'removed'; sha: null; diff?: string };
  const ask = async (commits: Array<[string, Changed[]]>, who: { agent: string; name: string } | undefined = { agent: 'agent', name: 'Robin' }) => {
    const gh = {
      resolveRef: async () => 'c'.repeat(40), tarball: async () => bytes,
      listCommits: async () => ({ commits: commits.map(([message], i) => ({ sha: String(i), message, date: `2030-05-14T0${9 - i}:00:00Z` })), more: false }),
      commitFiles: async (sha: string) => ({ parent: null, files: commits[Number(sha)][1] }),
    };
    const data = await (await feed(new Request('https://example.org/widget?v=7&sticky=1&check=1&own=1&limit=3&notes=1&names=1&hide=' + await ref('beta')), gh, 'main', 12, async () => {}, 'UTC', who)).json();
    return data.settings.last;
  };
  const edited = (path: string): Changed => ({ path, kind: 'edited', sha: null });
  const note = edited('notes/fleeting/Low tide.md');
  expect(await ask([['app: capture', []], ['agent: file the tide note\n\nMore.', [note]], ['agent: older', []]]))
    .toEqual({ by: 'Robin', text: 'File the tide note', at: '2030-05-14T08:00:00Z' });
  const removed: Changed = { path: 'inbox/a.md', kind: 'removed', sha: null, diff: '@@ -1,4 +0,0 @@\n----\n-private: true\n----\n-Body' };
  expect(await ask([['agent: secret', [edited('tasks/secret.md')]], ['agent: beta', [edited('tasks/beta.md')]], ['agent: gone', [removed]], ['agent: file the note', [note]]]))
    .toMatchObject({ text: 'File the note' });
  expect(await ask([['app: capture', []], ['code: agent: no', []]])).toBeUndefined();
});
