import { describe, expect, it } from 'vitest';
import { feed } from '../functions/widget';
import { WIDGET_PATH } from '../functions/lib/widget-config';
import { parseFile } from '../shared/frontmatter';
import { selectionRevision } from '../shared/points';
import { dueText, noteLines, stickyFeed, stickyLines, stickyRows } from '../shared/sticky';
import type { Item } from '../shared/types';
import { defaultWidgetSettings, parseWidgetSettings, selectWidgetTitles, type WidgetSettings } from '../shared/widget';
import { guessType } from '../shared/paths';
import { stickyPoint } from '../src/components/StickyLink';
import { buildTar, gzip } from './helpers';

const today = '2030-05-14';
const on: WidgetSettings = { ...defaultWidgetSettings, sticky: true };
type Files = Record<string, string>;

const md = (fields: Record<string, unknown>, body = '') =>
  '---\n' + Object.entries(fields).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n') + '\n---\n' + body;
const task = (title: string, fields: Record<string, unknown> = {}) => md({ type: 'task', title, status: 'open', ...fields }, 'SECRET BODY');
const project = (status: string, fields = {}) => md({ type: 'project', title: 'Garden plan', status, ...fields });
const note = (lines: string[], date = today, fields = {}) =>
  md({ type: 'brief', kind: 'sticky', date, created: date + 'T07:00', source: 'agent', ...fields }, lines.map((l) => `- ${l}\n`).join(''));

/** Items as the dashboard has them: the whole vault. */
const load = (files: Files): Item[] => Object.entries(files).map(([path, text]) => {
  const { fm, body, error } = parseFile(text);
  return { path, type: typeof fm.type === 'string' ? fm.type : guessType(path), fm, body, sha: 'x', ...(error ? { error } : {}) };
});
const lines = (files: Files, settings = on, day = today) => stickyLines(load(files), settings, day);
const texts = (files: Files, settings = on, day = today) => lines(files, settings, day).map((l) => `${l.group}: ${l.text}`);

describe('groups computed from the tasks', () => {
  it('puts near dates in Soon, nearest first, without a word for those behind', () => {
    const files = {
      'tasks/a.md': task('Return the library books', { due: '2030-05-10' }),
      'tasks/b.md': task('Order seeds', { due: '2030-05-21' }),
      'tasks/c.md': task('Pay the club', { due: '2030-05-15', priority: 'high' }),
      'tasks/d.md': task('Next month', { due: '2030-05-22' }),
      'tasks/e.md': task('Quote for the shed', { status: 'waiting', waiting_on: 'Someone', follow_up: '2030-05-12' }),
      'tasks/f.md': task('Not yet', { status: 'waiting', follow_up: '2030-05-15' }),
    };
    expect(texts(files)).toEqual(['soon: Pay the club · due tomorrow', 'soon: Quote for the shed · follow up', 'soon: Return the library books · due May 10']);
    expect(texts({ 'tasks/b.md': files['tasks/b.md'] })).toEqual(['soon: Order seeds · due May 21']);
    expect(texts(files).join()).not.toMatch(/late|overdue|Someone/i);
  });

  it('writes dates the same way before and after', () => {
    expect(dueText('2030-12-12', '2030-12-14')).toBe('due Dec 12');
    expect(dueText('2030-12-12', '2030-12-10')).toBe('due Dec 12');
    expect(dueText('2030-12-12T10:00', '2030-12-12')).toBe('due today');
    expect(dueText('2028-12-12', '2030-12-12')).toBe('due Dec 12, 2028');
  });

  it('lists each task once, in its first group, and Today keeps its own', () => {
    const files = {
      'projects/garden.md': project('active'),
      'tasks/a.md': task('Due and high', { due: today, priority: 'high', project: 'garden' }),
      'tasks/b.md': task('High', { priority: 'high', project: 'garden' }),
      'tasks/c.md': task('Plain', { project: 'garden' }),
      'tasks/d.md': task('Picked', { status: 'today', due: today, priority: 'high', project: 'garden' }),
      'tasks/e.md': task('Pinned', { pinned: true }),
      'tasks/f.md': task('No project'),
    };
    expect(texts(files)).toEqual(['soon: Due and high · due today', 'matters: High', 'could: Plain']);
    expect(selectWidgetTitles(load(files), on, today)).toEqual(['Pinned', 'Picked']);
    // what the title limit leaves out still finds its group
    expect(texts(files, { ...on, limit: 1 })).toEqual(['soon: Due and high · due today', 'soon: Picked · due today', 'matters: High', 'could: Plain']);
    expect(texts(files, { ...on, limit: 1, pinned: ['d'] })).toContain('matters: Pinned');
  });

  it('leaves out finished, scheduled, unreviewed, blocked and hidden tasks', () => {
    const base = { due: today, priority: 'high', project: 'garden' };
    const files = {
      'projects/garden.md': project('active'),
      'tasks/done.md': task('Done', { ...base, status: 'done' }),
      'tasks/dropped.md': task('Dropped', { ...base, status: 'dropped' }),
      'tasks/later.md': task('Later', { ...base, status: 'scheduled', scheduled: '2030-05-15' }),
      'tasks/review.md': task('Review', { ...base, review: 'obsidian' }),
      'tasks/first.md': task('First', { status: 'scheduled', scheduled: '2030-06-01' }),
      'tasks/second.md': task('Second', { ...base, after: 'first' }),
      'tasks/hidden.md': task('Hidden', base),
      'tasks/untitled.md': md({ type: 'task', status: 'open', ...base }),
      'tasks/broken.md': '---\ntype: task\ntitle: [\n---\n',
    };
    expect(texts(files, { ...on, hidden: ['hidden'] })).toEqual([]);
    expect(texts(files)).toEqual(['soon: Hidden · due today']);
    expect(texts({ ...files, 'tasks/first.md': task('First', { status: 'done' }) }, { ...on, hidden: ['hidden'] })).toEqual(['soon: Second · due today']);
  });

  it.each(['side', 'paused', 'done', 'dropped'])('shows tasks of a %s project only when due soon', (status) => {
    const files = {
      'projects/garden.md': project(status),
      'tasks/a.md': task('Due', { project: 'garden', due: '2030-05-16' }),
      'tasks/b.md': task('High', { project: 'garden', priority: 'high' }),
      'tasks/c.md': task('Plain', { project: 'garden' }),
    };
    expect(texts(files)).toEqual(['soon: Due · due May 16']);
    expect(texts({ ...files, 'projects/garden.md': project('permanent') })).toHaveLength(3);
  });

  it('turns through every open task, two a day, suggested ones first', () => {
    const files: Files = { 'projects/garden.md': project('active') };
    for (let i = 0; i < 9; i++) files[`tasks/t${i}.md`] = task('Task ' + i, { project: 'garden' });
    const seen = new Set<string>();
    for (let day = 10; day < 28; day++) {
      const shown = texts(files, on, '2030-05-' + day);
      expect(shown).toHaveLength(2);
      expect(texts(files, on, '2030-05-' + day)).toEqual(shown);
      shown.forEach((t) => seen.add(t));
    }
    expect(seen.size).toBe(9);
    files['tasks/t3.md'] = task('Task 3', { project: 'garden', proposed: '2030-05-12' });
    files['tasks/t4.md'] = task('Task 4', { project: 'garden', proposed: '2030-04-12' });
    expect(texts(files)[0]).toBe('could: Task 3');
    files['briefs/20300514-morning.md'] = md({ type: 'brief', kind: 'morning', date: today, proposed: ['t7'] });
    expect(texts(files).sort()).toEqual(['could: Task 3', 'could: Task 7']);
  });

  it('stays short', () => {
    const files: Files = { 'projects/garden.md': project('active') };
    for (let i = 0; i < 30; i++) files[`tasks/t${i}.md`] = task('Task ' + i, { project: 'garden', ...(i < 10 ? { due: today } : i < 20 ? { priority: 'high' } : {}) });
    expect(lines(files).map((l) => l.group)).toEqual(['soon', 'soon', 'soon', 'matters', 'matters', 'could', 'could']);
    files['briefs/20300514-sticky.md'] = note(['one', 'two', 'three', 'four', 'five', 'six']);
    expect(texts(files).slice(0, 5)).toEqual(['note: one', 'note: two', 'note: three', 'note: four', 'note: five']);
    expect(lines(files)).toHaveLength(7);
    expect(lines({ 'tasks/a.md': task('word '.repeat(60), { due: today }) })[0].text).toMatch(/^(word )+word… · due today$/);
  });

  it('is off until chosen, and older settings files stay valid', () => {
    const files = { 'tasks/a.md': task('A', { due: today }), 'briefs/20300514-sticky.md': note(['one']) };
    expect(texts(files, defaultWidgetSettings)).toEqual([]);
    expect(parseWidgetSettings(JSON.parse(JSON.stringify(defaultWidgetSettings)))).toEqual(defaultWidgetSettings);
    expect(parseWidgetSettings(on).sticky).toBe(true);
    expect(() => parseWidgetSettings({ ...on, sticky: 'yes' })).toThrow();
  });
});

describe('the assistant’s note', () => {
  const only = (path: string, text: string, day = today) => texts({ [path]: text }, on, day);

  it('counts when dated today or yesterday, the newest one first', () => {
    const a = 'briefs/20300514-sticky.md', b = 'briefs/20300513-sticky.md';
    expect(texts({ [b]: note(['old'], '2030-05-13'), [a]: note(['new']) })).toEqual(['note: new']);
    expect(only(b, note(['old'], '2030-05-13'))).toEqual(['note: old']);
    // an empty note is an answer too
    expect(texts({ [b]: note(['old'], '2030-05-13'), [a]: note([]) })).toEqual([]);
    expect(only(b, note(['old'], '2030-05-13'), '2030-05-15')).toEqual([]);
    expect(only('briefs/20300515-sticky.md', note(['ahead'], '2030-05-15'))).toEqual([]);
    expect(only(a, note(['wrong date'], '2030-05-01'))).toEqual([]);
    expect(only('briefs/note-20300514.md', note(['wrong name']))).toEqual([]);
    expect(only(a, note(['wrong kind'], today, { kind: 'morning' }))).toEqual([]);
    expect(only(a, note(['private'], today, { tags: ['no-widget'] }))).toEqual([]);
    expect(only(a, note(['private'], today, { private: true }))).toEqual([]);
  });

  it('reads plain text from top-level list lines', () => {
    const brief = load({ 'briefs/20300514-sticky.md': note([]) + [
      '# Heading', 'Paragraph', '* **Tulips** for `Ada`, _soon_', '  wrapped line', '  - nested', '- [ ] open box', '- [x] ticked box',
      '- <!-- hidden -->5 * 3 * 2 snake_case_name', '- Read [a paper](https://example.org/x/y) https://example.org/z', '- '].join('\n') })[0];
    expect(noteLines(brief)).toEqual([
      { text: 'Tulips for Ada, soon wrapped line', links: [] }, { text: 'open box', links: [] },
      { text: '5 * 3 * 2 snake_case_name', links: [] }, { text: 'Read a paper', links: [] },
    ]);
  });

  it('resolves links from briefs/ and drops what it cannot check', () => {
    const read = (line: string) => noteLines(load({ 'briefs/20300514-sticky.md': note([line]) })[0]);
    expect(read('[A](../tasks/a.md)')).toEqual([{ text: 'A', links: ['tasks/a.md'] }]);
    expect(read('See [B](<../notes/permanent/Field diary.md#top>) and [C](/projects/c.md "title")')).toEqual(
      [{ text: 'See B and C', links: ['notes/permanent/Field diary.md', 'projects/c.md'] }]);
    expect(read('[D](../notes/permanent/Field%20diary.md)')[0].links).toEqual(['notes/permanent/Field diary.md']);
    for (const line of ['[x](../../outside.md)', '[x](../config.yaml)', '[x](../.hyvault/widget.json)', '[x](../notes/a.pdf)', '[x](%E0%A4%A)',
      '[a [b] c](../tasks/a.md)', '[x](../tasks/a (1).md)', '[[a]]', '[x][ref]', 'open ../tasks/a.md', '[x](../notes/' + 'a'.repeat(1200) + '.md)',
      'app://vault/a', '[x](#top)', '[](../tasks/a.md)'])
      expect(read(line), line).toEqual([]);
  });

  it('applies the privacy rules to linked files and drops finished tasks', () => {
    const files = (linked: Files, target = '../tasks/a.md') => ({ 'briefs/20300514-sticky.md': note([`[Hint](${target})`, 'Plain']), ...linked });
    const shown = (linked: Files, target?: string, settings = on) => texts(files(linked, target), settings).includes('note: Hint');
    expect(shown({ 'tasks/a.md': task('A') })).toBe(true);
    expect(lines(files({ 'tasks/a.md': task('A') }))[0].item?.path).toBe('tasks/a.md');
    expect(shown({})).toBe(false);
    for (const fields of [{ status: 'done' }, { status: 'dropped' }, { status: 'scheduled', scheduled: '2030-05-20', done: today }, { private: true },
      { confidential: true }, { tags: ['no-widget'] }, { tags: ['privé'] }, { tags: 'x' }])
      expect(shown({ 'tasks/a.md': task('A', fields) }), JSON.stringify(fields)).toBe(false);
    expect(shown({ 'tasks/a.md': task('A') }, undefined, { ...on, hidden: ['a'] })).toBe(false);
    expect(shown({ 'tasks/a.md': task('A', { project: 'garden' }), 'projects/garden.md': project('active', { private: true }) })).toBe(false);
    expect(shown({ 'notes/permanent/n.md': md({ type: 'note' }) }, '../notes/permanent/n.md')).toBe(true);
    expect(shown({ 'notes/permanent/n.md': md({ type: 'note', tags: ['private'] }) }, '../notes/permanent/n.md')).toBe(false);
  });

  it('does not repeat a linked task below, nor one already in Today', () => {
    const files = { 'briefs/20300514-sticky.md': note(['[Seeds first](../tasks/a.md)', '[Again](../tasks/b.md)']),
      'tasks/a.md': task('Order seeds', { due: today }), 'tasks/b.md': task('Water', { status: 'today' }) };
    expect(texts(files)).toEqual(['note: Seeds first']);
  });

  it('never offers tasks of a private project', () => {
    expect(texts({ 'tasks/a.md': task('A', { due: today, project: 'garden' }), 'projects/garden.md': project('active', { tags: ['private'] }) })).toEqual([]);
  });
});

describe('rows for versions 5 to 9', () => {
  const sample = stickyLines(load({
    'briefs/20300514-sticky.md': note(['Remember tulips']), 'projects/garden.md': project('active'),
    'tasks/a.md': task('Order seeds', { due: today }), 'tasks/b.md': task('Plan beds', { priority: 'high', project: 'garden' }),
    'tasks/c.md': task('Clean pots', { project: 'garden' }),
  }), on, today);
  it('fits three rows and keeps every line', () => {
    expect(stickyRows([], sample)).toEqual(['Reminders\n–  Remember tulips', 'Soon\n–  Order seeds · due today', 'Matters\n–  Plan beds\n○  Could do\n–  Clean pots']);
    expect(stickyRows(['One'], sample.slice(0, 2))).toEqual(['One', 'Reminders\n–  Remember tulips', 'Soon\n–  Order seeds · due today']);
    const full = stickyRows(['One', 'Two', 'Three'], sample);
    expect(full).toHaveLength(3);
    expect(full.slice(0, 2)).toEqual(['One', 'Two\n○  Three']);
    expect(full[2].split('\n')).toHaveLength(8);
    expect(stickyRows(['One', 'Two', 'Three'], [])).toEqual(['One', 'Two', 'Three']);
  });
});

describe('the phone feed', () => {
  const vault: Files = {
    'briefs/20300514-sticky.md': note(['[Ask about the tulips](../tasks/tulips.md)', '[Old idea](<../notes/permanent/Field diary.md>)', '[Hush](../notes/permanent/secret.md)',
      '[Finished](../tasks/finished.md)', 'Free text https://example.org/path']),
    'briefs/20300514-morning.md': md({ type: 'brief', kind: 'morning', date: today, proposed: ['pots'] }, 'SECRET BODY'),
    'notes/permanent/Field diary.md': md({ type: 'note', title: 'Unseen title' }, 'SECRET BODY'),
    'notes/permanent/secret.md': md({ type: 'note', tags: ['private'] }),
    'projects/garden.md': project('active'),
    'projects/attic.md': project('side'),
    'tasks/tulips.md': task('Tulips'),
    'tasks/finished.md': task('Finished', { status: 'done', done: '2030-05-13' }),
    'tasks/step.md': task('Step one', { status: 'done', done: '2030-05-01' }),
    'tasks/next.md': task('Step two', { after: 'step', priority: 'high', project: 'garden' }),
    'tasks/blocked.md': task('Step three', { after: 'next', due: today }),
    'tasks/loop-a.md': task('Loop A', { after: 'loop-b', status: 'done' }),
    'tasks/loop-b.md': task('Loop B', { after: 'loop-c', due: today }),
    'tasks/loop-c.md': task('Loop C', { after: 'loop-a', status: 'waiting' }),
    'tasks/pots.md': task('Pots', { project: 'garden' }),
    'tasks/beds.md': task('Beds', { project: 'garden' }),
    'tasks/attic.md': task('Attic', { project: 'attic', priority: 'high' }),
    'tasks/picked.md': task('Picked', { status: 'today' }),
    'tasks/private.md': task('Hush task', { due: today, private: true }),
    'tasks/untyped.md': md({ title: 'Untyped', status: 'open', due: today }),
  };
  const head = 'c'.repeat(40);
  const noon = Date.parse(today + 'T12:00:00Z');
  async function get(query: string, settings: object = on, files = vault) {
    const archive = await gzip(buildTar([...Object.entries(files), [WIDGET_PATH, JSON.stringify(settings)]].map(([path, content]) => ({ path: 'repo/' + path, content }))));
    const real = Date.now;
    Date.now = () => noon;
    try {
      const res = await feed(new Request('https://example.org/widget?' + query), { resolveRef: async () => head, tarball: async () => archive }, 'main', 10, async () => {});
      return await res.json();
    } finally { Date.now = real; }
  }

  it('sends numbered groups to version 10, equal to what the dashboard selects', async () => {
    const expected = lines(vault);
    expect(expected.map((l) => l.text)).toEqual(['Ask about the tulips', 'Old idea', 'Free text', 'Loop B · due today', 'Step two', 'Pots', 'Beds']);
    // whichever pictures are chosen, and so whichever files were read for them
    for (const views of [['zen', 'garden'], ['tree', 'idea'], ['graph', 'heatmap'], ['week', 'tide']]) {
      const data = await get('v=7&sticky=1', { ...on, rotation: { minutes: 60, views } });
      expect(data.titles).toEqual(['Picked']);
      expect(data.settings.sticky).toEqual({ r: await selectionRevision(head, today), groups: stickyFeed(expected) });
    }
  });

  it('never carries links, paths, slugs, bodies or private text', async () => {
    for (const query of ['v=7&sticky=1', 'v=7', 'v=6', 'v=5']) {
      const data = await get(query);
      const wire = JSON.stringify([data.titles, data.settings.sticky]);
      expect(wire).toContain('Ask about the tulips');
      expect(wire).not.toMatch(/\.md|https?:|example\.org|tasks\/|notes\/|briefs|SECRET|Hush|Unseen|Finished|Untyped|proposed|"item"/);
      expect(JSON.stringify(data)).not.toMatch(/\.md|SECRET|Hush/);
    }
    for (const group of (await get('v=7&sticky=1')).settings.sticky.groups) expect(Object.keys(group)).toEqual(['label', 'lines']);
  });

  it('gives versions 5 to 9 the same lines in three rows, and older ones only titles', async () => {
    for (const query of ['v=5', 'v=6', 'v=7']) {
      const data = await get(query);
      expect(data.titles).toHaveLength(3);
      expect(data.titles[0]).toBe('Picked');
      for (const line of lines(vault)) expect(data.titles.join('\n')).toContain('\n–  ' + line.text);
      expect(data.settings.sticky).toBeUndefined();
    }
    for (const query of ['v=4', '']) expect((await get(query)).titles).toEqual(['Picked']);
  });

  it('changes nothing for anyone while it is off', async () => {
    for (const query of ['v=5', 'v=6', 'v=7', 'v=7&sticky=1']) {
      const data = await get(query, defaultWidgetSettings);
      expect(data.titles).toEqual(['Picked']);
      expect(data.settings.sticky).toBeUndefined();
    }
  });

  it('works without a note, a project or a task', async () => {
    expect((await get('v=7&sticky=1', on, {})).settings.sticky).toBeUndefined();
    expect((await get('v=7', on, { 'tasks/a.md': task('A', { due: today }) })).titles).toEqual(['Soon\n–  A · due today']);
  });

  it('reads the address of a tapped line', () => {
    expect(stickyPoint('#/today/sticky?point=2&r=' + 'a'.repeat(16))).toEqual({ point: 2, token: 'a'.repeat(16) });
    expect(stickyPoint('#/today/sticky?point=-1')).toEqual({ point: -1, token: '' });
    expect(stickyPoint('#/today/zen?point=2')).toBeUndefined();
  });
});
