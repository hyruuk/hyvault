// Markdown that shows its formatting while you write. The text is never
// changed: marks such as ** or [[ ]] are only hidden, and come back when the
// cursor touches them. This file works on the editor's state, without a DOM.

import { insertNewlineContinueMarkup, deleteMarkupBackward, markdownLanguage } from '@codemirror/lang-markdown';
import { Language, LanguageSupport, syntaxTree } from '@codemirror/language';
import { type ChangeSpec, EditorSelection, type EditorState, type Range, type StateCommand, type TransactionSpec } from '@codemirror/state';
import { Decoration, type DecorationSet, type EditorView, type KeyBinding, WidgetType } from '@codemirror/view';
import type { MarkdownConfig } from '@lezer/markdown';
import { parseWikilink } from './links';
import type { LinkTarget, Resolver } from './markdown';
import { fold } from './search';

const OPEN = 91, CLOSE = 93, BANG = 33;

/** `[[Title]]` and `![[file]]`, read like the note page reads them. */
const wikilinks: MarkdownConfig = {
  defineNodes: ['WikiLink', 'WikiEmbed'],
  parseInline: [{
    name: 'WikiLink',
    before: 'Link',
    parse(cx, next, pos) {
      const embed = next === BANG;
      const start = embed ? pos + 1 : pos;
      if (cx.char(start) !== OPEN || cx.char(start + 1) !== OPEN) return -1;
      for (let i = start + 2; i < cx.end; i++) {
        const c = cx.char(i);
        if (c === OPEN || c === 10) return -1;
        if (c !== CLOSE) continue;
        if (cx.char(i + 1) !== CLOSE || i === start + 2) return -1;
        return cx.addElement(cx.elt(embed ? 'WikiEmbed' : 'WikiLink', pos, i + 2));
      }
      return -1;
    },
  }],
};

// the ready-made markdown() also brings HTML, CSS and JavaScript parsers
const language = new Language(markdownLanguage.data, (markdownLanguage.parser as import('@lezer/markdown').MarkdownParser).configure(wikilinks), [], 'markdown');
export const markdownText = () => new LanguageSupport(language);

export const markdownKeys: KeyBinding[] = [
  { key: 'Enter', run: insertNewlineContinueMarkup },
  { key: 'Backspace', run: deleteMarkupBackward },
];

// ------------------------------------------------------------------ what replaces the marks

export class Bullet extends WidgetType {
  eq() { return true; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'live-bullet';
    el.textContent = '•';
    return el;
  }
  ignoreEvent() { return false; }
}

export class Tick extends WidgetType {
  constructor(readonly done: boolean) { super(); }
  eq(other: Tick) { return other.done === this.done; }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'live-tick';
    const box = el.appendChild(document.createElement('input'));
    box.type = 'checkbox';
    box.checked = this.done;
    box.setAttribute('aria-label', this.done ? 'Done' : 'To do');
    return el;
  }
  ignoreEvent() { return false; }
}

export class LinkLabel extends WidgetType {
  /** `target`: the name of a note that does not exist */
  constructor(readonly label: string, readonly href: string, readonly look: string, readonly target = '') { super(); }
  eq(other: LinkLabel) { return other.label === this.label && other.href === this.href && other.look === this.look && other.target === this.target; }
  toDOM() {
    const el = document.createElement('span');
    el.className = `wikilink ${this.look}`;
    if (this.href) el.dataset.href = this.href;
    if (this.target) {
      el.dataset.missing = this.target;
      el.title = `No note called “${this.target}”`;
    }
    el.textContent = this.label;
    return el;
  }
  ignoreEvent() { return false; }
}

/** Makes the element that shows a piece of Markdown: a picture, a table, a file. */
export type Show = (source: string, resized: () => void) => HTMLElement;

export class Shown extends WidgetType {
  constructor(readonly source: string, readonly show: Show) { super(); }
  eq(other: Shown) { return other.source === this.source; }
  toDOM(view: EditorView) { return this.show(this.source, () => view.requestMeasure()); }
  ignoreEvent() { return false; }
}

/** Where a link of the text leads, if a page may follow it. */
export function follow(url: string, resolve: Resolver): string {
  if (/^(?:https?|mailto|tel|zotero):/i.test(url) || url.startsWith('#/')) return url;
  if (!url || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(url)) return '';
  const [path, heading] = url.split('#');
  try {
    const target = resolve(decodeURIComponent(path));
    if (typeof target !== 'object' || target.missing || !target.href?.startsWith('#/')) return '';
    return target.href + (heading ? '#' + encodeURIComponent(decodeURIComponent(heading)) : '');
  } catch {
    return ''; // Invalid percent encoding in an imported link.
  }
}

const INLINE: Record<string, string> = { Emphasis: 'live-em', StrongEmphasis: 'live-strong', Strikethrough: 'live-strike', InlineCode: 'live-code' };
const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);
const hide = Decoration.replace({});
const css = (name: string) => Decoration.mark({ class: name });
const quiet = css('live-quiet');

const FILE_KEPT = /^ {0,3}📎\s*(?:Attachment kept in|Pièce jointe conservée dans) [^:\n]+?\s*:\s*\S/;
const touched = (state: EditorState, focused: boolean, a: number, b: number) => focused && state.selection.ranges.some((r) => r.from <= b && r.to >= a);

/** Tables and pieces of HTML, shown as they read while the cursor is elsewhere. */
export function decorateBlocks(state: EditorState, focused: boolean, show: Show): DecorationSet {
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === 'Document') return;
      if (node.name === 'Table' || node.name === 'HTMLBlock') {
        const from = state.doc.lineAt(node.from).from, to = state.doc.lineAt(node.to).to;
        if (!touched(state, focused, from, to)) out.push(Decoration.replace({ widget: new Shown(state.sliceDoc(from, to), show), block: true }).range(from, to));
      }
      return false; // only those that stand alone
    },
  });
  return Decoration.set(out, true);
}

/** The look of the text between two positions. `focused`: the cursor counts. */
export function decorate(state: EditorState, from: number, to: number, focused: boolean, resolve: Resolver, show?: Show): DecorationSet {
  const out: Range<Decoration>[] = [];
  const { doc } = state;
  const touches = (a: number, b: number) => touched(state, focused, a, b);
  const onLine = (pos: number) => { const l = doc.lineAt(pos); return touches(l.from, l.to); };
  const replace = (a: number, b: number, deco = hide) => { if (b > a) out.push(deco.range(a, b)); };
  const lines = (a: number, b: number, name: string, style?: string) => {
    for (let pos = a; pos <= b;) {
      const l = doc.lineAt(pos);
      out.push(Decoration.line({ class: name, attributes: style ? { style } : undefined }).range(l.from));
      pos = l.to + 1;
    }
  };

  // An empty line is the space between two paragraphs, and whole where someone writes.
  for (let pos = from; pos <= to;) {
    const l = doc.lineAt(pos);
    pos = l.to + 1;
    if (!l.text.trim() && !touches(l.from, l.to)) out.push(Decoration.line({ class: 'live-gap' }).range(l.from));
    else if (show && FILE_KEPT.test(l.text) && !touches(l.from, l.to)) replace(l.from, l.to, Decoration.replace({ widget: new Shown(l.text, show) }));
  }

  syntaxTree(state).iterate({
    from, to,
    enter(node) {
      const { name } = node;
      if (name === 'Escape') {
        if (touches(node.from, node.to)) out.push(quiet.range(node.from, node.from + 1));
        else replace(node.from, node.from + 1);
        return;
      }
      const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name);
      if (heading) {
        lines(node.from, node.to, `live-h live-h${heading[1]}`);
        return;
      }
      if (name === 'HeaderMark') {
        if (onLine(node.from)) { out.push(quiet.range(node.from, node.to)); return; }
        const line = doc.lineAt(node.from);
        // "## Title" loses its marks and the space; "Title ##" too
        const text = line.text.slice(node.to - line.from);
        if (text.trim()) replace(node.from, node.to + (/^\s*/.exec(text)![0].length));
        else if (node.from > line.from && line.text.slice(0, node.from - line.from).trim()) replace(node.from, node.to);
        else out.push(quiet.range(node.from, node.to));
        return;
      }
      if (INLINE[name]) {
        out.push(css(INLINE[name]).range(node.from, node.to));
        return;
      }
      if (MARKS.has(name)) {
        const parent = node.node.parent!;
        if (parent.name === 'FencedCode' && !touches(parent.from, parent.to)) lines(node.from, node.from, 'live-fence');
        if ((INLINE[parent.name] || parent.name === 'FencedCode') && !touches(parent.from, parent.to)) replace(node.from, node.to);
        else out.push(quiet.range(node.from, node.to));
        return;
      }
      if (name === 'WikiLink') {
        if (touches(node.from, node.to)) { out.push(css('live-link').range(node.from, node.to)); return false; }
        const l = parseWikilink(doc.sliceString(node.from + 2, node.to - 2));
        const info = resolve(l.target);
        const target: LinkTarget = typeof info === 'string' ? { label: info } : (info ?? {});
        const label = l.alias ?? target.label ?? (l.heading && l.target ? `${l.target} › ${l.heading}` : l.target || l.heading || '');
        const href = target.href && !target.missing ? target.href + (l.heading ? '#' + encodeURIComponent(l.heading) : '') : '';
        replace(node.from, node.to, Decoration.replace({ widget: new LinkLabel(label, href, target.missing ? 'is-missing' : target.quiet ? 'is-quiet' : 'is-found', target.missing ? l.target : '') }));
        return false;
      }
      if (name === 'WikiEmbed' || name === 'Image') {
        const source = doc.sliceString(node.from, node.to);
        if (!show || source.includes('\n')) { out.push(quiet.range(node.from, node.to)); return false; }
        const widget = new Shown(source, show);
        if (!touches(node.from, node.to)) replace(node.from, node.to, Decoration.replace({ widget }));
        else {
          // its text can be changed, and it stays in sight
          out.push(quiet.range(node.from, node.to), Decoration.widget({ widget, side: 1 }).range(node.to));
        }
        return false;
      }
      if (name === 'Link') {
        const marks = node.node.getChildren('LinkMark');
        const url = node.node.getChild('URL');
        if (!url || marks.length < 3) return;
        const text = [marks[0].to, marks[1].from] as const;
        const near = touches(node.from, node.to);
        const href = near ? '' : follow(doc.sliceString(url.from, url.to), resolve);
        if (text[1] > text[0]) out.push(Decoration.mark({ class: 'live-link', attributes: href ? { 'data-href': href } : undefined }).range(text[0], text[1]));
        if (near || text[1] <= text[0]) {
          out.push(quiet.range(marks[1].from, node.to));
          return;
        }
        replace(marks[0].from, marks[0].to);
        // a link title may run over two lines, and a hidden part may not
        if (doc.lineAt(marks[1].from).number === doc.lineAt(node.to).number) replace(marks[1].from, node.to);
        return;
      }
      if (name === 'URL' && node.node.parent?.name !== 'Link' && node.node.parent?.name !== 'LinkReference') {
        const url = doc.sliceString(node.from, node.to);
        const href = touches(node.from, node.to) ? '' : follow(/^www\./i.test(url) ? `https://${url}` : url, resolve);
        out.push(Decoration.mark({ class: 'live-link', attributes: href ? { 'data-href': href } : undefined }).range(node.from, node.to));
        return;
      }
      if (name === 'ListMark') {
        const line = doc.lineAt(node.from);
        const before = line.text.slice(0, node.from - line.from);
        const space = /^[ \t]+/.exec(line.text.slice(node.to - line.from));
        if (!space) return;
        let depth = 0;
        for (let p = node.node.parent; p; p = p.parent) if (p.name === 'ListItem') depth++;
        const list = node.node.parent?.parent?.name;
        const task = node.node.parent?.getChild('Task')?.getChild('TaskMarker');
        lines(line.from, line.from, 'live-item', `--depth:${depth}`);
        // the indentation is drawn by the line itself
        if (!before.trim()) replace(line.from, node.from);
        if (task && doc.lineAt(task.from).number === line.number) {
          const done = /x/i.test(doc.sliceString(task.from, task.to));
          const end = task.to + (doc.sliceString(task.to, task.to + 1) === ' ' ? 1 : 0);
          replace(node.from, end, Decoration.replace({ widget: new Tick(done) }));
          if (done && end < line.to) out.push(css('live-done').range(end, line.to));
        } else if (list === 'BulletList') replace(node.from, node.to + 1, Decoration.replace({ widget: new Bullet() }));
        else out.push(css('live-number').range(node.from, node.to + 1));
        return;
      }
      if (name === 'Blockquote') { lines(Math.max(node.from, from), Math.min(node.to, to), 'live-quote'); return; }
      if (name === 'QuoteMark') {
        if (onLine(node.from)) out.push(quiet.range(node.from, node.to));
        else replace(node.from, node.to + (doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0));
        return;
      }
      if (name === 'HorizontalRule') {
        if (!onLine(node.from)) { lines(node.from, node.from, 'live-rule'); replace(node.from, node.to); }
        return;
      }
      if (name === 'FencedCode' || name === 'CodeBlock') { lines(node.from, node.to, 'live-block'); return; }
      if (name === 'CodeInfo' && !touches(node.node.parent!.from, node.node.parent!.to)) { replace(node.from, node.to); return; }
      if (name === 'Table') { lines(node.from, node.to, 'live-table'); return; }
      if (name === 'CodeInfo' || name === 'TableDelimiter' || name === 'Comment' || name === 'CommentBlock' || name === 'HTMLTag') out.push(quiet.range(node.from, node.to));
    },
  });
  return Decoration.set(out, true);
}

// ------------------------------------------------------------------ changes made by the buttons

/** Put marks around the selection (or the word at the cursor), or take them away. */
export const wrap = (mark: string): StateCommand => ({ state, dispatch }) => {
  const n = mark.length;
  dispatch(state.update(state.changeByRange((range) => {
    const word = range.empty ? state.wordAt(range.head) : null;
    let { from, to } = word ?? range;
    // a selection made with a double click may end with a space
    const text = state.sliceDoc(from, to);
    from += text.length - text.trimStart().length;
    to = Math.max(from, to - (text.length - text.trimEnd().length));
    const has = (a: number, b: number) => {
      if (state.sliceDoc(a, a + n) !== mark || state.sliceDoc(b - n, b) !== mark || b - a < 2 * n) return false;
      // one * around **bold** is part of it
      return n > 1 || (state.sliceDoc(a - 1, a) !== mark && state.sliceDoc(b, b + 1) !== mark && (state.sliceDoc(a + 1, a + 2) !== mark || b - a < 4));
    };
    const outer = has(from - n < 0 ? from : from - n, to + n);
    const inner = has(from, to);
    if (outer && from >= n) {
      return { changes: [{ from: from - n, to: from }, { from: to, to: to + n }], range: EditorSelection.range(range.anchor - n, range.head - n) };
    }
    if (inner) return { changes: [{ from, to: from + n }, { from: to - n, to }], range: EditorSelection.range(from, to - 2 * n) };
    return {
      changes: [{ from, insert: mark }, { from: to, insert: mark }],
      range: range.empty ? EditorSelection.cursor(range.head + n) : EditorSelection.range(from + n, to + n),
    };
  }), { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

const LEAD = /^(\s*(?:>\s?)*\s*)(?:(#{1,6})\s+|([-*+]|\d{1,9}[.)])\s+(\[[ xX]\]\s+)?)?/;

function eachLine(state: EditorState, change: (text: string) => string): TransactionSpec {
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  const { from, to } = state.selection.main;
  const single = state.doc.lineAt(from).number === state.doc.lineAt(to).number;
  for (const range of state.selection.ranges) {
    for (let pos = range.from; pos <= range.to;) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (seen.has(line.number) || (!single && !line.text.trim())) continue;
      seen.add(line.number);
      const next = change(line.text);
      if (next === line.text) continue;
      // change the start of the line only, so the cursor keeps its place
      let end = 0;
      while (end < next.length && end < line.text.length && next[next.length - 1 - end] === line.text[line.text.length - 1 - end]) end++;
      changes.push({ from: line.from, to: line.to - end, insert: next.slice(0, next.length - end) });
    }
  }
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1), scrollIntoView: true, userEvent: 'input' };
}

/** Heading 2, then 3, then plain text again. */
export const heading: StateCommand = ({ state, dispatch }) => {
  const now = LEAD.exec(state.doc.lineAt(state.selection.main.from).text)?.[2]?.length ?? 0;
  const next = now === 0 || now === 1 ? '## ' : now === 2 ? '### ' : '';
  dispatch(state.update(eachLine(state, (text) => text.replace(LEAD, (_all, lead: string) => lead + next))));
  return true;
};

/** Turn lines into a list or steps to tick, or back into plain text. */
export const list = (kind: 'bullet' | 'step'): StateCommand => ({ state, dispatch }) => {
  const mark = kind === 'step' ? '- [ ] ' : '- ';
  const first = LEAD.exec(state.doc.lineAt(state.selection.main.from).text);
  const same = !!first?.[3] && !!first[4] === (kind === 'step');
  dispatch(state.update(eachLine(state, (text) => text.replace(LEAD, (_all, lead: string) => lead + (same ? '' : mark)))));
  return true;
};

export const quote: StateCommand = ({ state, dispatch }) => {
  const quoted = /^\s*>/.test(state.doc.lineAt(state.selection.main.from).text);
  dispatch(state.update(eachLine(state, (text) => quoted ? text.replace(/^\s*>\s?/, '') : `> ${text}`)));
  return true;
};

/** `[[` where the cursor is, or around the selected words. */
export const startLink: StateCommand = ({ state, dispatch }) => {
  dispatch(state.update(state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    if (!text || /[[\]\n]/.test(text)) return { changes: { from: range.to, insert: '[[' }, range: EditorSelection.cursor(range.to + 2) };
    return { changes: { from: range.from, to: range.to, insert: `[[${text}` }, range: EditorSelection.cursor(range.from + 2 + text.length) };
  }), { scrollIntoView: true, userEvent: 'input' }));
  return true;
};

/** Tick or untick the step whose line holds this position. */
export function toggleStep(state: EditorState, pos: number): TransactionSpec | undefined {
  const line = state.doc.lineAt(pos);
  const m = /^((?:\s*>)*\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])\]/.exec(line.text);
  if (!m) return undefined;
  const at = line.from + m[1].length;
  return { changes: { from: at, to: at + 1, insert: m[2] === ' ' ? 'x' : ' ' }, userEvent: 'input' };
}

/** The link that the cursor touches, to follow it from the keyboard. */
export function linkAt(state: EditorState, resolve: Resolver): string {
  const at = state.selection.main.head;
  for (const side of [-1, 1] as const) {
    for (let node: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(at, side); node; node = node.parent) {
      if (node.name === 'WikiLink') {
        const l = parseWikilink(state.sliceDoc(node.from + 2, node.to - 2)), target = resolve(l.target);
        if (typeof target === 'object' && target.href && !target.missing) return target.href + (l.heading ? '#' + encodeURIComponent(l.heading) : '');
      }
      const url = node.name === 'URL' ? node : node.name === 'Link' ? node.getChild('URL') : null;
      if (url) return follow(state.sliceDoc(url.from, url.to), resolve);
    }
  }
  return '';
}

export interface LinkChoice {
  title: string;
  /** what goes between [[ and ]] */
  target: string;
  detail: string;
}

/** Titles after `[[`, found without accents or capitals. */
export function linkChoices(before: string, links: LinkChoice[]): { from: number; found: LinkChoice[] } | null {
  const m = /\[\[([^[\]\n|#]*)$/.exec(before);
  if (!m) return null;
  const words = fold(m[1]).split(/\s+/).filter(Boolean);
  const rank = (title: string) => (words.length && fold(title).startsWith(words[0]) ? 0 : 1);
  const found = links.filter((l) => { const t = fold(l.title); return words.every((w) => t.includes(w)); });
  if (words.length) found.sort((a, b) => rank(a.title) - rank(b.title));
  return { from: before.length - m[1].length, found: found.slice(0, 40) };
}

