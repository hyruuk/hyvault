import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state';
import { expect, test } from 'vitest';
import { Bullet, decorate, heading, linkChoices, LinkLabel, list, markdownText, quote, startLink, Tick, toggleStep, wrap } from '../src/lib/live';

const resolve = (target: string) => target === 'Tides' ? { href: '#/notes/tides' } : target === 'buy-seeds' ? { href: '#/tasks/buy-seeds', label: 'Buy the seeds' } : { missing: true };

/** The text as it looks: hidden marks gone, widgets in braces. `|` is the cursor. */
function look(source: string, focused = true) {
  const at = source.replace(/\[\[[^\]]*\]\]/g, (m) => m.replace(/\|(?!des)/g, '¦')).indexOf('|');
  const doc = at < 0 ? source : source.slice(0, at) + source.slice(at + 1);
  const state = EditorState.create({ doc, selection: { anchor: Math.max(at, 0) }, extensions: markdownText() });
  ensureSyntaxTree(state, doc.length, 1000);
  const parts: Array<[number, number, string]> = [];
  decorate(state, 0, doc.length, focused && at >= 0, resolve).between(0, doc.length, (from, to, deco) => {
    if (from === to || deco.spec.class) return;
    const w = deco.spec.widget;
    parts.push([from, to, w instanceof Bullet ? '•' : w instanceof Tick ? (w.done ? '{x}' : '{ }') : w instanceof LinkLabel ? `{${w.label}${w.look === 'is-missing' ? '?' : ''}}` : '']);
  });
  let out = '', pos = 0;
  for (const [from, to, text] of parts.sort((a, b) => a[0] - b[0])) {
    expect(from).toBeGreaterThanOrEqual(pos);
    expect(doc.slice(from, to)).not.toContain('\n');
    out += doc.slice(pos, from) + text;
    pos = to;
  }
  return out + doc.slice(pos);
}

test('marks are hidden away from the cursor, and shown where it is', () => {
  expect(look('## Low tide')).toBe('Low tide');
  expect(look('## Low| tide')).toBe('## Low tide');
  expect(look('a **bold** and *soft* ~~old~~ `code`')).toBe('a bold and soft old code');
  expect(look('a **bo|ld** and *soft*')).toBe('a **bold** and soft');
  expect(look('a **bo|ld**', false)).toBe('a bold');
  expect(look('# One\n\n> said\n\n---\n')).toBe('One\n\nsaid\n\n\n');
  expect(look('see [the map](https://example.org/a_b) now')).toBe('see the map now');
  expect(look('Title\n===')).toBe('Title\n===');
});

test('links to notes show what the note page shows', () => {
  expect(look('[[Tides]] [[Tides|the sea]] [[Tides#Moon]] [[Nowhere]] [[buy-seeds]]')).toBe('{Tides} {the sea} {Tides › Moon} {Nowhere?} {Buy the seeds}');
  expect(look('x [[Ti|des]]')).toBe('x [[Tides]]');
  expect(look('`[[Tides]]` ![[shell.png]] [[ ]')).toBe('[[Tides]] ![[shell.png]] [[ ]');
});

test('lists and steps', () => {
  expect(look('- one\n  - two\n- [ ] do\n- [x] did\n\n1. first')).toBe('•one\n•two\n{ }do\n{x}did\n\n1. first');
  expect(look('-')).toBe('-');
  expect(look('```\n- [ ] no\n**no**\n```')).toBe('```\n- [ ] no\n**no**\n```');
});

function run(command: StateCommand, source: string) {
  const a = source.indexOf('|'), b = source.lastIndexOf('|');
  const doc = source.replaceAll('|', '');
  let state = EditorState.create({ doc, selection: EditorSelection.range(a, a === b ? a : b - 1), extensions: markdownText() });
  command({ state, dispatch: (tr) => { state = tr.state; } });
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return from === to ? `${text.slice(0, from)}|${text.slice(from)}` : `${text.slice(0, from)}|${text.slice(from, to)}|${text.slice(to)}`;
}

test('buttons add marks and take them away', () => {
  const bold = wrap('**'), italic = wrap('*');
  expect(run(bold, 'a |word| b')).toBe('a **|word|** b');
  expect(run(bold, 'a **|word|** b')).toBe('a |word| b');
  expect(run(bold, 'a |**word**| b')).toBe('a |word| b');
  expect(run(bold, 'a wo|rd b')).toBe('a **wo|rd** b');
  expect(run(bold, '|')).toBe('**|**');
  expect(run(bold, '**|**')).toBe('|');
  expect(run(italic, 'a **|word|** b')).toBe('a ***|word|*** b');
  expect(run(italic, 'a *|word|* b')).toBe('a |word| b');
  expect(run(bold, 'a |word |b')).toBe('a **|word|** b');
  expect(run(heading, 'tid|es')).toBe('## tid|es');
  expect(run(heading, '## tid|es')).toBe('### tid|es');
  expect(run(heading, '### tid|es')).toBe('tid|es');
  expect(run(list('bullet'), 'on|e')).toBe('- on|e');
  expect(run(list('step'), '- on|e')).toBe('- [ ] on|e');
  expect(run(list('step'), '- [x] on|e')).toBe('on|e');
  expect(run(list('step'), '|')).toBe('- [ ] |');
  expect(run(list('bullet'), '|a\n\nb|').replaceAll('|', '')).toBe('- a\n\n- b');
  expect(run(quote, 'sa|id')).toBe('> sa|id');
  expect(run(quote, '> sa|id')).toBe('sa|id');
  expect(run(startLink, 'see |tides| now')).toBe('see [[tides| now');
});

test('a tick changes one character', () => {
  const state = EditorState.create({ doc: 'a\n- [ ] b\n- c' });
  expect(state.update(toggleStep(state, 4)!).state.doc.toString()).toBe('a\n- [x] b\n- c');
  expect(toggleStep(state, 11)).toBeUndefined();
});

test('titles offered after [[', () => {
  const links = ['The sea', 'Élan', 'Sea glass'].map((title) => ({ title, target: title, detail: '' }));
  const titles = (before: string) => linkChoices(before, links)?.found.map((l) => l.title);
  expect(titles('see [[')).toEqual(['The sea', 'Élan', 'Sea glass']);
  expect(titles('see [[sea')).toEqual(['Sea glass', 'The sea']);
  expect(titles('see [[elan')).toEqual(['Élan']);
  expect(titles('see [[sea|x')).toBeUndefined();
  expect(titles('see [[sea]] ')).toBeUndefined();
});
