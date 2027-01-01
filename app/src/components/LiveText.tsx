// The Markdown editor of notes, tasks and projects. Loaded only when someone
// writes: see Writer.tsx.

import { autocompletion, completionStatus, startCompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, undo } from '@codemirror/commands';
import { Compartment, EditorState, Prec, StateEffect, StateField, Transaction } from '@codemirror/state';
import { drawSelection, EditorView, keymap, placeholder, type PluginValue, ViewPlugin, type ViewUpdate, type Command, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { decorate, decorateBlocks, heading, linkAt, linkChoices, type LinkChoice, list, markdownKeys, markdownText, quote, type Show, startLink, toggleStep, wrap } from '../lib/live';
import { renderMarkdown, type Resolver } from '../lib/markdown';
import { Icon, type IconName, showPictures } from './ui';

export interface LiveTextProps {
  text: string;
  label: string;
  placeholder?: string;
  busy?: boolean;
  /** Each new number puts the cursor in the text. */
  focus?: number;
  /** Written where it is read, with this look, instead of in a field. */
  page?: string;
  /** The file of the text, to find the pictures beside it. */
  path?: string;
  /** A step was ticked on the line that starts here. True: it is taken care of. */
  onStep?: (at: number, done: boolean) => boolean;
  /** A link to a note that does not exist was chosen. */
  onMissing?: (title: string) => void;
  resolve: Resolver;
  links: () => LinkChoice[];
  onInput: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
  /** Filled with a way to add a line where the cursor is. */
  insert?: { current: ((text: string) => void) | null };
  /** Shown next to the formatting buttons. */
  children?: ComponentChildren;
}

const linkCommand: Command = (view) => startLink(view) && startCompletion(view);

const linksAt = (state: EditorState, pos: number, links: () => LinkChoice[]) => {
  const line = state.doc.lineAt(pos), at = linkChoices(line.text.slice(0, pos - line.from), links());
  return at && { from: line.from + at.from, found: at.found };
};

const complete = (links: () => LinkChoice[]) => (cx: CompletionContext): CompletionResult | null => {
  const at = linksAt(cx.state, cx.pos, links);
  if (!at) return null;
  return {
    from: at.from,
    filter: false,
    // with the letter just typed, not a moment later: see `suggest`
    update: (_now, _from, _to, next) => complete(links)(next),
    options: at.found.map((l) => ({
      label: l.title,
      detail: l.detail,
      apply(view, _c, from, to) {
        const end = view.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to;
        view.dispatch({ changes: { from, to: end, insert: `${l.target}]]` }, selection: { anchor: from + l.target.length + 2 }, userEvent: 'input.complete' });
      },
    })),
  };
};

/**
 * The list of notes opens after `[[`, and sleeps the rest of the time. By itself it would look for something to offer
 * a moment after each letter, and redraw the text while the keyboard of an older Android writes the next one there:
 * that letter then lands on the wrong side of the cursor. So it also waits for a short pause before it opens.
 */
const suggest = (links: () => LinkChoice[]) => {
  let pause = 0;
  const wanted = (state: EditorState) => !completionStatus(state) && !!linksAt(state, state.selection.main.head, links)?.found.length;
  return [autocompletion({ override: [complete(links)], icons: false, activateOnTyping: false }),
  EditorView.updateListener.of(({ state, transactions, view }) => {
    if (transactions.some((tr) => tr.docChanged || tr.selection)) clearTimeout(pause);
    if (!transactions.some((tr) => tr.docChanged && (tr.isUserEvent('input.type') || tr.isUserEvent('delete.backward'))) || !wanted(state)) return;
    pause = window.setTimeout(() => { if (view.dom.isConnected && wanted(view.state)) startCompletion(view); }, 250);
  })];
};

function live(resolve: () => Resolver, show?: Show) {
  const plugin = ViewPlugin.fromClass(class implements PluginValue {
    look: DecorationSet;
    constructor(view: EditorView) { this.look = this.draw(view); }
    draw(view: EditorView) {
      // whole lines on screen, in one pass
      const { from, to } = view.viewport;
      return decorate(view.state, from, to, view.hasFocus, resolve(), show);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.look = this.draw(u.view);
    }
  }, { decorations: (p) => p.look });
  return plugin;
}

/** Tables take the place of whole lines, which the editor has to know before it draws. */
function blocks(show: Show) {
  const near = StateEffect.define<boolean>();
  const field = StateField.define<{ focused: boolean; look: DecorationSet }>({
    create: (state) => ({ focused: false, look: decorateBlocks(state, false, show) }),
    update(value, tr) {
      let { focused } = value;
      for (const e of tr.effects) if (e.is(near)) focused = e.value;
      if (focused === value.focused && !tr.docChanged && !tr.selection && syntaxTree(tr.startState) === syntaxTree(tr.state)) return value;
      return { focused, look: decorateBlocks(tr.state, focused, show) };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.look),
  });
  return [field, EditorView.focusChangeEffect.of((_state, focused) => near.of(focused))];
}

/** As a click on a link of any page does. */
function go(href: string) {
  if (href.startsWith('#/')) { location.hash = href; return; }
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
}

const same = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ');

const TOOLS: Array<[IconName | string, string, Command]> = [
  ['H', 'Heading', heading],
  ['B', 'Bold (Ctrl+B)', wrap('**')],
  ['I', 'Italic (Ctrl+I)', wrap('*')],
  ['list', 'List', list('bullet')],
  ['steps', 'Steps to tick', list('step')],
  ['quote', 'Quote', quote],
  ['link', 'Link to a note (Ctrl+K)', linkCommand],
  ['undo', 'Undo (Ctrl+Z)', undo],
];

export default function LiveText(props: LiveTextProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const lock = useRef(new Compartment());
  /** What was typed here and has not come back as `text` yet. */
  const typed = useRef<string[]>([]);

  // before the page is drawn: the text read a moment ago leaves without an empty frame
  useLayoutEffect(() => {
    const p = latest.current;
    const show: Show = (source, resized) => {
      const el = document.createElement('span');
      el.className = `live-shown prose ${p.page ?? ''}`;
      el.innerHTML = renderMarkdown(source, latest.current.resolve, latest.current.path);
      // nothing to see: its text, so that it can still be found
      if (!el.textContent?.trim() && !el.querySelector('img')) { el.className = 'live-quiet'; el.textContent = source; }
      showPictures(el, resized);
      return el;
    };
    const state = EditorState.create({
      doc: p.text,
      selection: { anchor: p.text.length },
      extensions: [
        Prec.high(keymap.of([
          { key: 'Mod-s', run: () => (latest.current.onSave(), true), preventDefault: true },
          { key: 'Mod-Enter', run: () => (latest.current.onSave(), true) },
          { key: 'Mod-b', run: wrap('**') },
          { key: 'Mod-i', run: wrap('*') },
          { key: 'Mod-k', run: linkCommand },
          { key: 'Alt-Enter', run: (v) => { const href = linkAt(v.state, latest.current.resolve); if (href) go(href); return !!href; } },
          { key: 'Tab', run: (v) => inList(v) && indentMore(v) },
          { key: 'Shift-Tab', run: (v) => inList(v) && indentLess(v) },
          ...markdownKeys,
        ])),
        keymap.of([...historyKeymap, ...defaultKeymap.filter((k) => k.key !== 'Escape')]),
        keymap.of([{ key: 'Escape', run: () => (latest.current.onCancel(), true) }]),
        history(),
        drawSelection(),
        suggest(() => latest.current.links()),
        markdownText(),
        live(() => latest.current.resolve, p.page === undefined ? undefined : show),
        p.page === undefined ? [] : blocks(show),
        EditorView.lineWrapping,
        // the line being written stays clear of the menu above and of the tools below
        p.page === undefined ? [] : EditorView.scrollMargins.of(() => ({ top: 110, bottom: 76 })),
        EditorState.tabSize.of(2),
        EditorView.contentAttributes.of({ 'aria-label': p.label, spellcheck: 'true', autocapitalize: 'sentences', autocorrect: 'on' }),
        p.placeholder ? placeholder(p.placeholder) : [],
        lock.current.of(EditorState.readOnly.of(!!p.busy)),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged || u.transactions.every((tr) => !tr.docChanged || tr.annotation(Transaction.remote))) return;
          const text = u.state.doc.toString();
          typed.current.push(text);
          latest.current.onInput(text);
        }),
        EditorView.domEventHandlers({
          mousedown(e, v) {
            const el = e.target as HTMLElement;
            if (el.closest('.live-tick')) {
              e.preventDefault();
              const at = v.posAtDOM(el.closest('.live-tick')!), change = v.state.readOnly ? undefined : toggleStep(v.state, at);
              const done = !el.closest('.live-tick')!.querySelector('input')!.checked;
              if (change && !latest.current.onStep?.(v.state.doc.lineAt(at).from, done)) v.dispatch(change);
              return true;
            }
            // a link is followed by the click, and the cursor stays where it was
            if (e.button || !leads(el)) return false;
            e.preventDefault();
            return true;
          },
          click(e) {
            const el = e.target as HTMLElement, to = leads(el);
            // the box is redrawn from the text, never by the browser
            if (to || el.closest('.live-tick')) e.preventDefault();
            if (to?.href) go(to.href);
            else if (to?.missing) latest.current.onMissing!(to.missing);
            return !!to;
          },
          paste(e, v) {
            // a web address pasted over words becomes a link
            const url = e.clipboardData?.getData('text/plain').trim() ?? '';
            const { from, to, empty } = v.state.selection.main;
            const words = v.state.sliceDoc(from, to);
            if (empty || !/^https?:\/\/[^\s()]+$/i.test(url) || /[[\]\n]/.test(words) || /^https?:/i.test(words)) return false;
            e.preventDefault();
            v.dispatch({ changes: { from, to, insert: `[${words}](${url})` }, selection: { anchor: from + words.length + url.length + 4 }, userEvent: 'input.paste' });
            return true;
          },
        }),
      ],
    });
    const leads = (el: HTMLElement) => {
      const { href, missing } = el.closest<HTMLElement>('[data-href], [data-missing], .live-shown a[href]')?.dataset ?? {};
      if (href) return { href };
      const a = el.closest<HTMLAnchorElement>('.live-shown a[href]')?.getAttribute('href');
      if (a) return { href: a };
      return missing && latest.current.onMissing ? { missing } : undefined;
    };
    const v = new EditorView({ state, parent: host.current! });
    view.current = v;
    if (p.insert) p.insert.current = (line) => {
      // on lines of its own, after the one being written
      const at = v.state.doc.lineAt(v.state.selection.main.head);
      const text = `${at.text.trim() ? '\n\n' : ''}${line}\n\n`;
      v.dispatch({ changes: { from: at.to, insert: text }, selection: { anchor: at.to + text.length }, scrollIntoView: true, userEvent: 'input' });
    };
    // `#/notes/…#Heading` goes to that heading, on screen or not
    const toHeading = () => {
      let name;
      try { name = same(decodeURIComponent(location.hash.split('#')[2] ?? '')); } catch { return; }
      if (!name || p.page === undefined) return;
      for (let n = 1; n <= v.state.doc.lines; n++) {
        const line = v.state.doc.line(n), found = /^#{1,6}\s+(.+?)\s*#*$/.exec(line.text);
        if (found && same(found[1].replace(/[*`]|\[\[|\]\]/g, '')) === name) return v.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 20 }) });
      }
    };
    toHeading();
    addEventListener('hashchange', toHeading);
    return () => { removeEventListener('hashchange', toHeading); v.destroy(); view.current = null; if (p.insert) p.insert.current = null; };
  }, []);

  // The file changed elsewhere, or the text was put back: only what differs is replaced.
  useLayoutEffect(() => {
    const v = view.current, at = typed.current.lastIndexOf(props.text);
    if (at >= 0) { typed.current.splice(0, at + 1); return; }
    if (!v) return;
    const now = v.state.doc.toString(), next = props.text.replace(/\r\n?/g, '\n');
    if (now === next) return;
    typed.current = [];
    let from = 0, end = 0;
    const most = Math.min(now.length, next.length);
    while (from < most && now[from] === next[from]) from++;
    while (end < most - from && now[now.length - 1 - end] === next[next.length - 1 - end]) end++;
    v.dispatch({ changes: { from, to: now.length - end, insert: next.slice(from, next.length - end) }, annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] });
  }, [props.text]);

  useEffect(() => { if (props.focus) view.current?.focus(); }, [props.focus]);

  useEffect(() => {
    view.current?.dispatch({ effects: lock.current.reconfigure(EditorState.readOnly.of(!!props.busy)) });
  }, [props.busy]);

  return (
    <>
      <div ref={host} class={props.page === undefined ? 'input live-text note-body' : `live-text is-page ${props.page}`} />
      <div class="live-bar" onPointerDown={keepFocus} onMouseDown={keepFocus}><div class="live-tools" role="toolbar" aria-label="Formatting">
        {TOOLS.map(([icon, label, run]) => (
          <button type="button" key={label} class="btn btn-quiet btn-icon" aria-label={label} title={label} disabled={props.busy}
            onClick={() => { const v = view.current; if (v) { v.focus(); run(v); } }}>
            {icon.length === 1 ? <span class={`live-tool-${icon}`} aria-hidden="true">{icon}</span> : <Icon name={icon as IconName} size={17} />}
          </button>
        ))}
      </div>{props.children}</div>
    </>
  );
}

/** The text keeps the focus, and the phone its keyboard: without it, the tools would move away from the finger. */
const keepFocus = (e: Event) => e.preventDefault();

/** Tab moves a list item. Anywhere else it leaves the editor, as in any form. */
function inList(v: EditorView): boolean {
  return /^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(v.state.doc.lineAt(v.state.selection.main.head).text);
}
