import { expect, it } from 'vitest';
import type { Item } from '../shared/types';
import { defaultWidgetSettings as defaults, parseWidgetSettings, selectWidgetTitles } from '../shared/widget';

function task(slug: string, fields = {}): Item {
  return { path: 'tasks/' + slug + '.md', fm: { title: slug, status: 'today', ...fields }, type: 'task', body: 'Private body', sha: 'abc' };
}

it('validates display settings and rejects malformed privacy lists', () => {
  const valid = { theme: 'paper', layout: 'compact', showHeader: false, limit: 1, pinned: ['task-a'], hidden: ['task-b'] };
  expect(parseWidgetSettings(valid)).toEqual(valid);
  expect(parseWidgetSettings(defaults)).toEqual(defaults);
  for (const patch of [{ limit: 0 }, { limit: '1' }, { showHeader: 1 }, { layout: '' }, { theme: null }, { debug: true },
    { hidden: null }, { hidden: ['../task'] }, { pinned: [7] }, { pinned: ['a','a'] }, { hidden: ['a'], pinned: ['a'] }]) {
    expect(() => parseWidgetSettings({ ...defaults, ...patch })).toThrow();
  }
});

it('preserves pin order, then picks by priority within the limit', () => {
  const items = [task('a'), task('b', {priority:'high'}), task('c'), task('d')];
  expect(selectWidgetTitles(items, { ...defaults, pinned:['d','c'] }, '2026-04-04')).toEqual(['d','c','b']);
  expect(selectWidgetTitles(items, { ...defaults, hidden:['b'], limit:1 }, '2026-04-04')).toEqual(['a']);
});

it('pins never override visibility or today eligibility', () => {
  const items = [task('a',{private:true}),task('b',{tags:['CONFIDENTIAL']}),task('c',{tags:['no-widget']}),
    task('d',{tags:'private'}),task('e',{status:'done'}),task('f'),task('g')];
  expect(selectWidgetTitles(items, { ...defaults, hidden:['f'], pinned:['a','b','c','d','e','f'] }, '2026-04-04')).toEqual(['g']);
});
