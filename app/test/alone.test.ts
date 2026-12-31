import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseFile } from '../shared/frontmatter';
import { feed } from '../functions/lib/feed';
import { checkTask } from '../functions/lib/check';
import { itemRef } from '../shared/refs';
import { fromUtf8, utf8 } from '../functions/lib/bytes';
import { namesOf } from '../src/alone/names';
import { Alone } from '../src/alone/server';
import type { Shell } from '../src/alone/shell';
import { MemoryGitHub } from '../src/demo/github';
import { buildTar, gzip } from './helpers';

const TASK = '---\ntype: task\ntitle: Water the fern\nstatus: todo\ntoday: 2026-05-04\n---\nSlowly.\n';
const FILES = new Map<string, string | null>([
  ['config.yaml', 'timezone: Europe/Paris\nowner_id: sam\n'],
  ['.hyvault/install.json', '{"agent_id": "helper", "agent_name": "Helper", "timezone": "UTC"}'],
  ['tasks/fern.md', TASK],
]);

/** What the app does around the pages, over a GitHub in memory. */
function phone() {
  const github = new MemoryGitHub(new Map(FILES), []);
  const held = new Map<string, { method: string; path: string; body: string }>();
  const state = { sha: '', offline: false, archives: 0, changed: 0, asked: [] as string[], status: 0 };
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
    if (archive) {
      state.archives++;
      kept.set(archive, await gzip(buildTar(github.files().map((f) => ({ path: `sam-vault-1/${f.path}`, content: fromUtf8(f.data) })))));
      state.sha = archive;
      return new Response(kept.get(archive) as BodyInit);
    }
    return github.fetch('https://api.github.com' + path, { method, headers: init?.headers, body: method === 'GET' ? undefined : body });
  });
  const alone = new Alone(shell, real as typeof fetch);
  vi.stubGlobal('fetch', alone.fetch);
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k) });
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(path, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {});
    return { status: res.status, data: await res.json() as any };
  };
  return { alone, call, github, state, damage: (sha: string) => kept.set(sha, utf8('not an archive')) };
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
    expect((await call('/api/write', { path: task.path, sha: task.sha, fm: { status: 'todo' }, message: 'x', ref: 'main' })).status).toBe(409);
  });

  it('downloads a commit once, and opens it without a connection', async () => {
    const { call, state } = phone();
    await call('/api/snapshot?fresh=1');
    await call('/api/snapshot?fresh=1');
    expect(state.archives).toBe(1);
    state.offline = true;
    const kept = await call('/api/snapshot');
    expect(kept.data).toMatchObject({ saved: true, sha: state.sha });
    expect(kept.data.items).toHaveLength(1);
    await expect(call('/api/snapshot?fresh=1')).rejects.toThrow(TypeError);
    await expect(call('/api/write', { path: 'tasks/fern.md', sha: 'x', fm: {}, message: 'x' })).rejects.toThrow(TypeError);
  });

  it('keeps a capture made offline, and sends it once', async () => {
    const { call, state, github } = phone();
    await call('/api/snapshot?fresh=1');
    state.offline = true;
    const capture = { path: 'inbox/20260504-0800-fog.md', fm: { type: 'capture' }, body: 'Fog.\n', message: 'capture "Fog"', ref: 'main' };
    expect((await call('/api/create', capture)).status).toBe(201);
    expect((await call('/api/snapshot')).data.items.map((i: any) => i.path)).toContain(capture.path);
    await expect(call('/api/create', { ...capture, path: 'notes/fleeting/fog.md' })).rejects.toThrow(TypeError);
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
