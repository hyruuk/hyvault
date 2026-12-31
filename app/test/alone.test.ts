import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseFile } from '../shared/frontmatter';
import { feed } from '../functions/lib/feed';
import { checkTask } from '../functions/lib/check';
import { itemRef } from '../shared/refs';
import { fromUtf8, utf8 } from '../functions/lib/bytes';
import { namesOf } from '../src/alone/names';
import { Alone } from '../src/alone/server';
import type { Pictures } from '../src/alone/pictures';
import type { Shell } from '../src/alone/shell';
import { MemoryGitHub } from '../src/demo/github';
import { buildTar, gzip } from './helpers';

const TASK = '---\ntype: task\ntitle: Water the fern\nstatus: todo\ntoday: 2026-05-04\n---\nSlowly.\n';
const NOTE = '---\ntype: note\nkind: fleeting\ntags: [sea]\n---\nMorning.\n\nThe tide was low.\n\nEvening.\n';
const PATH = 'notes/fleeting/Tides.md', PHOTO = 'attachments/2026/20260504-081530-ab12.jpg', JPEG = '/9j/4AAQSkZJRg==';
const FILES = new Map<string, string | null>([
  ['config.yaml', 'timezone: Europe/Paris\nowner_id: sam\n'],
  ['.hyvault/install.json', '{"agent_id": "helper", "agent_name": "Helper", "timezone": "UTC"}'],
  ['tasks/fern.md', TASK],
  [PATH, NOTE],
]);

/** Photos kept on the phone, without its database. */
class Drawer implements Pictures {
  kept = new Map<string, { bytes: Uint8Array; waiting: boolean }>();
  async get(path: string) { return this.kept.get(path)?.bytes; }
  async put(path: string, bytes: Uint8Array, waiting: boolean) { this.kept.set(path, { bytes, waiting }); }
  async sent(path: string) { this.kept.get(path)!.waiting = false; }
}

/** What the app does around the pages, over a GitHub in memory. */
function phone() {
  const github = new MemoryGitHub(new Map(FILES), []);
  const held = new Map<string, { method: string; path: string; body: string }>();
  const state = { sha: '', offline: false, archives: 0, changed: 0, asked: [] as string[], status: 0, lose: '' };
  const kept = new Map<string, Uint8Array>();
  const shell: Shell = {
    about: () => JSON.stringify({ repo: 'sam/vault', ref: 'main', sha: state.sha }),
    hold: (method, path, body) => { held.set(String(held.size), { method, path, body }); return String(held.size - 1); },
    changed: () => { state.changed++; },
    forget: () => { state.sha = ''; kept.clear(); },
    colour: () => {}, settings: () => {}, ready: () => {}, answer: () => {},
  };
  const real = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const { method, path, body } = held.get(/^\/github\/(\d+)$/.exec(url)![1])!;
    state.asked.push(`${method} ${path}`);
    const archive = /\/tarball\/([0-9a-f]{40})$/.exec(path)?.[1];
    if (archive && kept.has(archive)) return new Response(kept.get(archive) as BodyInit);
    if (state.offline) return new Response(null, { status: 503, headers: { 'X-Offline': '1' } });
    if (state.status) return new Response('{}', { status: state.status });
    if (state.lose && method === state.lose) {
      state.lose = '';
      await github.fetch('https://api.github.com' + path, { method, headers: init?.headers, body });
      return new Response(null, { status: 503, headers: { 'X-Offline': '1' } });
    }
    if (archive) {
      state.archives++;
      kept.set(archive, await gzip(buildTar(github.files().map((f) => ({ path: `sam-vault-1/${f.path}`, content: fromUtf8(f.data) })))));
      state.sha = archive;
      return new Response(kept.get(archive) as BodyInit);
    }
    return github.fetch('https://api.github.com' + path, { method, headers: init?.headers, body: method === 'GET' ? undefined : body });
  });
  const drawer = new Drawer();
  const alone = new Alone(shell, real as typeof fetch, drawer);
  vi.stubGlobal('fetch', alone.fetch);
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k) });
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(path, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {});
    return { status: res.status, data: await res.json() as any };
  };
  /** Someone else changes the vault. */
  const elsewhere = (path: string, change: (text: string) => string | null) => github.fetch('https://api.github.com/repos/sam/vault/git/trees', { method: 'POST', body: JSON.stringify({ tree: [{ path, content: change(github.head.files.get(path) ?? '') ?? undefined }] }) })
    .then((r) => r.json()).then(({ sha }) => github.fetch('https://api.github.com/repos/sam/vault/git/commits', { method: 'POST', body: JSON.stringify({ message: 'elsewhere', tree: sha }) }))
    .then((r) => r.json()).then(({ sha }) => github.fetch('https://api.github.com/repos/sam/vault/git/refs/heads/main', { method: 'PATCH', body: JSON.stringify({ sha }) }));
  /** Open the vault, then lose the connection. */
  const leave = async () => {
    const { items } = (await call('/api/snapshot?fresh=1')).data;
    state.offline = true;
    return items.find((i: any) => i.path === PATH);
  };
  const edit = (sha: string, body: string, message = 'edit') => call('/api/write', { path: PATH, sha, body, message, ref: 'main' });
  const text = (path = PATH) => github.head.files.get(path);
  const back = async () => { state.offline = false; return (await call('/api/snapshot?fresh=1')).data; };
  return { alone, call, github, state, drawer, elsewhere, leave, edit, text, back, damage: (sha: string) => kept.set(sha, utf8('not an archive')) };
}

afterEach(() => vi.unstubAllGlobals());

describe('the pages inside the app', () => {
  it('reads who is who from the vault', async () => {
    const { alone } = phone();
    expect(await alone.names()).toEqual({ owner: 'sam', agent: 'helper', agentName: 'Helper', codeName: undefined, timezone: 'Europe/Paris' });
    const broken = [{ path: 'config.yaml', data: utf8('owner_id: Not valid\ntimezone: Nowhere/None\n') }];
    expect(namesOf(broken)).toEqual({ agentName: undefined, codeName: undefined, timezone: 'UTC' });
    expect(namesOf([{ path: 'config.yaml', data: utf8('owner_id: agent\n') }]).owner).toBeUndefined();
  });

  it('opens, edits, then reads the change again', async () => {
    const { call, state, github } = phone();
    const first = await call('/api/snapshot?fresh=1');
    expect(first.data).toMatchObject({ repo: 'sam/vault', ref: 'main', sha: github.head.sha });
    expect(first.data.saved).toBeUndefined();
    const task = first.data.items.find((i: any) => i.path === 'tasks/fern.md');
    const saved = await call('/api/write', { path: task.path, sha: task.sha, fm: { status: 'done' }, message: 'done', ref: 'main' });
    expect(saved.status).toBe(200);
    expect(state.changed).toBe(1);
    expect(parseFile(github.head.files.get('tasks/fern.md')!).fm.status).toBe('done');
    // the assistant is told, as online
    expect([...github.head.files.keys()].some((p) => p.startsWith('handoff/') && p.includes('to-helper'))).toBe(true);
    const next = await call('/api/snapshot?fresh=1');
    expect(next.data.sha).toBe(github.head.sha);
    // from the text before: both changes are in the file
    const late = await call('/api/write', { path: task.path, sha: task.sha, fm: { priority: 'high' }, message: 'x', ref: 'main' });
    expect(late.data).toMatchObject({ merged: [{ path: task.path, both: false }], files: [{ fm: { status: 'done', priority: 'high' } }] });
    expect((await call('/api/write', { path: task.path, sha: 'a'.repeat(40), fm: {}, message: 'x', ref: 'main' })).status).toBe(409);
  });

  it('downloads a commit once, and opens it without a connection', async () => {
    const { call, state } = phone();
    await call('/api/snapshot?fresh=1');
    await call('/api/snapshot?fresh=1');
    expect(state.archives).toBe(1);
    state.offline = true;
    const kept = await call('/api/snapshot');
    expect(kept.data).toMatchObject({ saved: true, sha: state.sha });
    expect(kept.data.items).toHaveLength(2);
    await expect(call('/api/snapshot?fresh=1')).rejects.toThrow(TypeError);
    await expect(call('/api/undo', { commit: 'a'.repeat(40), paths: ['tasks/fern.md'], message: 'x' })).rejects.toThrow(TypeError);
  });

  it('keeps a capture made offline, and sends it once', async () => {
    const { call, state, github } = phone();
    await call('/api/snapshot?fresh=1');
    state.offline = true;
    const capture = { path: 'inbox/20260504-0800-fog.md', fm: { type: 'capture' }, body: 'Fog.\n', message: 'capture "Fog"', ref: 'main' };
    expect((await call('/api/create', capture)).status).toBe(201);
    expect((await call('/api/snapshot')).data.items.map((i: any) => i.path)).toContain(capture.path);
    state.offline = false;
    const back = await call('/api/snapshot?fresh=1');
    expect(back.data.items.filter((i: any) => i.path === capture.path)).toHaveLength(1);
    expect(github.head.message).toBe('app: capture "Fog"');
    expect(github.head.files.get(capture.path)).toContain('Fog.');
    const { sha } = github.head;
    await call('/api/snapshot?fresh=1');
    expect(github.head.sha).toBe(sha);

    // The first answer was lost: the same capture is not saved twice. Another file of that name is left alone.
    localStorage.setItem('hyvault.waiting:sam/vault', JSON.stringify([
      { path: capture.path, text: github.head.files.get(capture.path), message: 'app: again' },
      { path: capture.path, text: 'Something else\n', message: 'app: other' },
    ]));
    await call('/api/snapshot?fresh=1');
    expect(github.head.files.get('inbox/20260504-0800-fog-2.md')).toBe('Something else\n');
    expect(localStorage.getItem('hyvault.waiting:sam/vault')).toBeNull();
  });

  it('keeps a message made offline, and files a waiting capture', async () => {
    const { call, state, github } = phone();
    await call('/api/snapshot?fresh=1');
    state.offline = true;
    const message = { path: 'handoff/20260504-0800-sam-to-helper-hello.md', fm: { type: 'handoff', from: 'sam', to: 'helper', status: 'open' }, body: 'Hello.\n', message: 'message', ref: 'main' };
    const capture = { path: 'inbox/20260504-0800-shell.md', fm: { type: 'capture' }, body: 'A shell.\n', message: 'capture', ref: 'main' };
    expect((await call('/api/create', message)).status).toBe(201);
    const { sha } = (await call('/api/create', capture)).data.files[0];
    expect((await call('/api/snapshot')).data.items.find((i: any) => i.path === message.path).type).toBe('handoff');
    state.offline = false;
    const filed = await call('/api/commit', { message: 'file', ref: 'main', changes: [{ path: capture.path, content: null, sha }, { path: 'tasks/shell.md', content: TASK }] });
    expect(filed.status).toBe(200);
    expect(github.head.files.has(message.path)).toBe(true);
    expect(github.head.files.has('tasks/shell.md')).toBe(true);
    expect(github.head.files.get(capture.path)).toBeNull();
  });

  it('says when the key is refused', async () => {
    const { call, state } = phone();
    state.status = 401;
    const res = await call('/api/snapshot?fresh=1');
    expect(res.status).toBe(502);
    expect(res.data.message).toContain('no longer accepts the key');
  });

  it('explains an empty repository, and downloads a damaged copy again', async () => {
    const { alone, call, state } = phone();
    state.status = 409;
    await expect(alone.names()).rejects.toMatchObject({ code: 'github_409' });
    expect((await call('/api/snapshot?fresh=1')).data.message).toContain('empty');
    state.status = 0;
    await call('/api/snapshot?fresh=1');
    const other = phone();
    other.state.sha = 'f'.repeat(40);
    other.damage(other.state.sha);
    expect((await other.alone.names()).owner).toBe('sam');
    expect(other.state.sha).toBe(other.github.head.sha);
  });

  it('tells the assistant about a task ticked on the widget', async () => {
    const { alone, github } = phone();
    const id = await itemRef({ path: 'tasks/fern.md', type: 'task' });
    const tick = new Request('https://app.invalid/widget', { method: 'POST', body: JSON.stringify({ id, day: '2026-05-04' }), headers: { 'Content-Type': 'application/json' } });
    expect((await checkTask(tick, await alone.writer(), alone.ref, 'UTC')).status).toBe(200);
    expect([...github.head.files.keys()].some((p) => p.includes('to-helper'))).toBe(true);
  });

  it('prepares the widget from the same copy', async () => {
    const { alone, call, state } = phone();
    await call('/api/snapshot?fresh=1');
    const res = await feed(new Request('https://app.invalid/widget?v=7&sticky=1&check=1&own=1'), alone.gh, alone.ref, 100, undefined, 'UTC');
    expect(await res.json()).toMatchObject({ versionCode: 100, revision: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(state.archives).toBe(1);
  });
});

describe('changes made without a connection', () => {
  it('keeps an edit, shows it, and sends it once', async () => {
    const p = phone(), note = await p.leave();
    const first = await p.edit(note.sha, NOTE.split('---\n')[2] + '\nNight.\n', 'edit "Tides"');
    expect(first).toMatchObject({ status: 200, data: { waiting: true, commit: '' } });
    expect(p.state.changed).toBeGreaterThan(0);
    const shown = (await p.call('/api/snapshot')).data;
    expect(shown).toMatchObject({ saved: true, waiting: 1 });
    expect(shown.items.find((i: any) => i.path === PATH)).toMatchObject({ sha: first.data.files[0].sha, body: expect.stringContaining('Night.') });
    // then again, from there
    await p.edit(first.data.files[0].sha, 'All new.\n', 'edit "Tides"');
    expect(p.text()).toBe(NOTE);
    const before = p.github.head.sha;
    const home = await p.back();
    expect(home.waiting).toBeUndefined();
    expect(p.text()).toContain('All new.');
    expect(p.github.head.message).toBe('app: edit "Tides"');
    expect(p.github.head.parent!.sha).toBe(before);
    await p.back();
    expect(p.github.head.parent!.sha).toBe(before);
  });

  it('shows what was saved online before the connection went, and does not send it again', async () => {
    const p = phone(), note = await p.leave();
    p.state.offline = false;
    expect((await p.edit(note.sha, note.body + '\nNight.\n')).data.waiting).toBeUndefined();
    const { sha } = p.github.head;
    p.state.offline = true;
    const shown = (await p.call('/api/snapshot')).data;
    expect(shown.waiting).toBeUndefined();
    const item = shown.items.find((i: any) => i.path === PATH);
    expect(item.body).toContain('Night.');
    p.state.offline = false;
    await p.edit(item.sha, item.body + '\nDawn.\n');
    await p.back();
    expect(p.github.head.parent!.sha).toBe(sha);
    expect(p.text()).toContain('Night.\n\nDawn.');
    expect(localStorage.getItem('hyvault.waiting:sam/vault')).toBeNull();
  });

  it('puts it together with a change made elsewhere', async () => {
    const p = phone(), note = await p.leave();
    await p.edit(note.sha, note.body.replace('Morning', 'Early morning'));
    await p.elsewhere(PATH, (t) => t.replace('[sea]', '[sea, moon]') + '\nNight.\n');
    const home = await p.back();
    expect(p.text()).toContain('tags: [sea, moon]');
    expect(p.text()).toContain('Early morning.\n\nThe tide was low.\n\nEvening.\n\nNight.\n');
    expect(home.both).toBeUndefined();
  });

  it('keeps both versions of a passage, says it once, and goes on from the text of the page', async () => {
    const p = phone(), note = await p.leave();
    const mine = await p.edit(note.sha, note.body.replace('The tide was low.', 'No wind at all.'));
    await p.elsewhere(PATH, (t) => t.replace('The tide was low.', 'Fog until noon.'));
    expect((await p.back()).both).toEqual([PATH]);
    expect((await p.back()).both).toBeUndefined();
    expect(p.text()).toContain('Fog until noon.\n\nNo wind at all.\n\nEvening.');
    // an editor opened before the connection came back
    const { data } = await p.edit(mine.data.files[0].sha, note.body.replace('The tide was low.', 'No wind at all.').replace('Evening.', 'Late evening.'));
    expect(data.merged).toEqual([{ path: PATH, both: false }]);
    expect(p.text()).toContain('Fog until noon.\n\nNo wind at all.\n\nLate evening.');
  });

  it('does not repeat a change whose answer was lost', async () => {
    for (const lost of ['PATCH', 'POST']) {
      const p = phone(), note = await p.leave();
      p.state.offline = false;
      p.state.lose = lost;
      const mine = await p.edit(note.sha, note.body.replace('The tide was low.', 'No wind at all.'));
      expect(mine.data.waiting).toBe(true);
      await p.edit(mine.data.files[0].sha, note.body.replace('The tide was low.', 'No wind at all, and warm.'));
      expect(p.text()!.match(/wind/g)).toHaveLength(1);
      expect(p.text()).toContain('and warm');
    }
    // sent with a merge that kept both, then sent again
    const p = phone(), note = await p.leave();
    await p.edit(note.sha, note.body.replace('The tide was low.', 'No wind at all.'));
    await p.elsewhere(PATH, (t) => t.replace('The tide was low.', 'Fog until noon.'));
    p.state.lose = 'PATCH';
    await expect(p.back()).rejects.toThrow(TypeError).catch(() => undefined);
    await p.back();
    expect(p.text()!.match(/wind/g)).toHaveLength(1);
    expect(p.text()!.match(/Fog/g)).toHaveLength(1);
  });

  it('follows a file that moved, and brings back one that was removed', async () => {
    const p = phone(), note = await p.leave();
    await p.edit(note.sha, note.body + '\nNight.\n');
    await p.elsewhere('notes/permanent/Tides.md', () => NOTE.replace('Evening', 'Dusk'));
    await p.elsewhere(PATH, () => null);
    await p.back();
    expect(p.text() ?? null).toBeNull();
    expect(p.text('notes/permanent/Tides.md')).toContain('Dusk.\n\nNight.');

    const q = phone(), other = await q.leave();
    await q.edit(other.sha, other.body + '\nNight.\n');
    await q.elsewhere(PATH, () => null);
    await q.back();
    expect(q.text()).toContain('Night.');
  });

  it('files a capture, and leaves one that someone wrote in meanwhile', async () => {
    for (const touched of [false, true]) {
      const p = phone();
      const path = 'inbox/20260504-0800-shell.md';
      const { data } = await p.call('/api/create', { path, fm: { type: 'capture' }, body: 'A shell.\n', message: 'capture', ref: 'main' });
      await p.leave();
      const filed = await p.call('/api/commit', { message: 'file', ref: 'main', changes: [{ path, content: null, sha: data.files[0].sha }, { path: 'tasks/shell.md', content: TASK }] });
      expect(filed.data.waiting).toBe(true);
      const paths = (await p.call('/api/snapshot')).data.items.map((i: any) => i.path);
      expect(paths).toContain('tasks/shell.md');
      expect(paths).not.toContain(path);
      if (touched) await p.elsewhere(path, (t) => t + 'Blue.\n');
      await p.back();
      expect(p.text('tasks/shell.md')).toBe(TASK);
      expect(p.text(path) ?? null).toEqual(touched ? expect.stringContaining('Blue.') : null);
    }
  });

  it('sends the others when GitHub refuses one, and says why', async () => {
    const p = phone(), note = await p.leave();
    await p.edit(note.sha, 'Mine.\n');
    await p.call('/api/write', { path: 'tasks/fern.md', sha: (await p.call('/api/snapshot')).data.items.find((i: any) => i.path === 'tasks/fern.md').sha, fm: { status: 'done' }, message: 'done', ref: 'main' });
    const real = p.github.fetch.bind(p.github);
    p.github.fetch = async (url, init) => (init?.method === 'POST' && String(init.body).includes('Mine.') ? new Response('{}', { status: 403 }) : real(url, init));
    const home = await p.back();
    expect(home).toMatchObject({ waiting: 1, stuck: expect.stringContaining('Read and write') });
    expect(home.items.find((i: any) => i.path === PATH).body).toBe('Mine.\n');
    expect(p.text('tasks/fern.md')).toContain('status: done');
    p.github.fetch = real;
    expect((await p.back()).waiting).toBeUndefined();
    expect(p.text()).toContain('Mine.');
  });
});

describe('photos', () => {
  const add = (p: ReturnType<typeof phone>, note: any) => p.call('/api/commit', { message: 'photo', ref: 'main',
    changes: [{ path: PHOTO, picture: JPEG }, { path: PATH, body: `${note.body}\n![Photo](/${PHOTO})\n`, sha: note.sha }] });
  const bytes = async (path: string) => { const res = await fetch(`/api/picture?path=${path}`); return res.ok ? Buffer.from(await res.arrayBuffer()).toString('base64') : res.status; };

  it('keeps a photo and its note in one commit, out of the archive', async () => {
    const p = phone(), note = await p.leave();
    p.state.offline = false;
    const { data } = await add(p, note);
    expect(data.files.map((f: any) => f.path)).toEqual([PATH]);
    expect(p.github.head.parent!.files.has(PHOTO)).toBe(false);
    expect(p.drawer.kept.get(PHOTO)!.waiting).toBe(false);
    expect(p.text(PHOTO)).toMatch(/^picture:/);
    expect(p.text('attachments/.gitattributes')).toBe('* export-ignore\n');
    expect(await bytes(PHOTO)).toBe(JPEG);
    expect(await bytes('attachments/none.jpg')).toBe(404);
    expect(await bytes('config.yaml')).toBe(400);
    p.state.offline = true;
    expect(await bytes(PHOTO)).toBe(JPEG);
  });

  it('waits with its note, and is sent once', async () => {
    const p = phone(), note = await p.leave();
    expect((await add(p, note)).data.waiting).toBe(true);
    expect(await bytes(PHOTO)).toBe(JPEG);
    expect(p.drawer.kept.get(PHOTO)!.waiting).toBe(true);
    await p.back();
    expect(p.drawer.kept.get(PHOTO)!.waiting).toBe(false);
    expect(p.text()).toContain(PHOTO);
    expect(p.text(PHOTO)).toMatch(/^picture:/);
    const { sha } = p.github.head;
    await p.back();
    expect(p.github.head.sha).toBe(sha);
  });

  it('refuses what is not a photo, or another place', async () => {
    const p = phone();
    await p.leave();
    for (const change of [{ path: PHOTO, picture: 'PHNjcmlwdD4=' }, { path: 'AGENTS.md', picture: JPEG }, { path: 'attachments/2026/../x.jpg', picture: JPEG }, { path: PHOTO, picture: 7 }])
      expect((await p.call('/api/commit', { message: 'x', ref: 'main', changes: [change] })).status).toBe(400);
  });
});
