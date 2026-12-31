import { expect, it } from 'vitest';
import type { Item } from '../shared/types';
import { noteIndex } from '../src/lib/data';
import { buildGraph, isThemeVisible, visibleTheme, viewOf } from '../src/lib/graph';
import { readKnowledge, themesOfNote, themeTags } from '../src/lib/knowledge';

const note = (path: string, kind: string): Item => ({ path, type: 'note', fm: { type: 'note', kind }, body: '', sha: 's' });
const both = 'notes/drafts/Tides and ferns.md';
const fern = 'notes/drafts/Ferns.md';
const story = 'notes/fleeting/A story.md';
const jam = 'notes/personal/Jam.md';
const loose = 'notes/drafts/Loose.md';
const items = [note(both, 'draft'), note(fern, 'draft'), note(story, 'fleeting'), note(jam, 'personal'), note(loose, 'draft')];
const themes = [
  { id: 'tides', tag: 'tides', label: 'Tides', keywords: ['moon'], notes: [both], research: true },
  { id: 'ferns', tag: 'ferns', label: 'Ferns', keywords: ['spore'], notes: [both, fern], research: true },
  { id: 'tales', tag: 'tales', label: 'Tales', notes: [story], research: false },
  { id: 'jams', tag: 'jams', label: 'Jams', notes: [jam], research: false },
  { id: 'empty', tag: 'empty', label: 'Empty', notes: [], research: false },
];
const graph = (raw: Record<string, unknown>) => buildGraph(noteIndex(items), readKnowledge(raw));
const node = (g: ReturnType<typeof graph>, id: string) => g.nodes.find((n) => n.id === id)!;

it('keeps every theme of a note, and hides it only when all are hidden', () => {
  const raw = { themes: { themes } };
  expect(themesOfNote(readKnowledge(raw)).get(both)!.map((t) => t.id)).toEqual(['tides', 'ferns']);
  const n = node(graph(raw), both);
  expect([n.theme, n.themes]).toEqual(['tides', ['tides', 'ferns']]);
  expect(visibleTheme(n, new Set(['tides']))).toBe('ferns');
  expect(isThemeVisible(n, new Set(['tides']))).toBe(true);
  expect(isThemeVisible(n, new Set(['tides', 'ferns']))).toBe(false);
  expect(isThemeVisible(node(graph(raw), loose), new Set(['tides', 'ferns']))).toBe(true);
});

it('follows the nightly choice of a main theme unless it is out of date', () => {
  const at = (theme: string) => node(graph({ themes: { themes }, graph: { nodes: [{ id: both, theme }], edges: [] } }), both).themes;
  expect(at('ferns')).toEqual(['ferns', 'tides']);
  expect(at('t07')).toEqual(['tides', 'ferns']);
});

it('treats notes of tag themes as personal by their own kind, and clustered ones by their theme', () => {
  const g = graph({ themes: { themes } });
  expect(viewOf(g, { perso: false, hideIsolated: false, similar: true }).nodes.map((n) => n.id).sort()).toEqual([both, fern, story, loose].sort());
  expect(g.themes.map((t) => [t.id, t.count, t.personal])).toEqual([['tides', 1, false], ['ferns', 2, false], ['tales', 1, false], ['jams', 1, true]]);
  const old = graph({ themes: { themes: [{ id: 't01', label: 'Mixed', notes: [story, jam], research: false }] } });
  expect(node(old, story).personal).toBe(true);
  expect(old.themes[0].personal).toBe(true);
});

it('tags a reading note with the tag of its theme', () => {
  const [tides] = readKnowledge({ themes: { themes } }).themes!;
  expect(themeTags(tides)).toEqual(['tides']);
  expect(themeTags({ ...tides, tag: undefined })).toEqual(['moon']);
});
