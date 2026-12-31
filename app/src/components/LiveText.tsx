// The Markdown editor of notes, tasks and projects. Loaded only when someone
// writes: see Writer.tsx.

import { autocompletion, startCompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, undo } from '@codemirror/commands';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import { drawSelection, EditorView, keymap, placeholder, type PluginValue, ViewPlugin, type ViewUpdate, type Command, type DecorationSet } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { decorate, heading, linkChoices, type LinkChoice, list, markdownKeys, markdownText, quote, startLink, toggleStep, wrap } from '../lib/live';
import type { Resolver } from '../lib/markdown';
import { Icon, type IconName } from './ui';

export interface LiveTextProps {
  text: string;
  label: string;
  placeholder?: string;
  busy?: boolean;
  /** The cursor starts here at the end of the text. */
  autoFocus?: boolean;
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

const complete = (links: () => LinkChoice[]) => (cx: CompletionContext): CompletionResult | null => {
  const line = cx.state.doc.lineAt(cx.pos);
  const at = linkChoices(line.text.slice(0, cx.pos - line.from), links());
  if (!at) return null;
  return {
    from: line.from + at.from,
    filter: false,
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

function live(resolve: () => Resolver) {
  const plugin = ViewPlugin.fromClass(class implements PluginValue {
    look: DecorationSet;
    constructor(view: EditorView) { this.look = this.draw(view); }
    draw(view: EditorView) {
      // whole lines on screen, in one pass
      const { from, to } = view.viewport;
      return decorate(view.state, from, to, view.hasFocus, resolve());
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.look = this.draw(u.view);
    }
  }, { decorations: (p) => p.look });
  return plugin;
}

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

  useEffect(() => {
    const p = latest.current;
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
          { key: 'Tab', run: (v) => inList(v) && indentMore(v) },
          { key: 'Shift-Tab', run: (v) => inList(v) && indentLess(v) },
          ...markdownKeys,
        ])),
        keymap.of([...historyKeymap, ...defaultKeymap.filter((k) => k.key !== 'Escape')]),
        keymap.of([{ key: 'Escape', run: () => (latest.current.onCancel(), true) }]),
        history(),
        drawSelection(),
        autocompletion({ override: [complete(() => latest.current.links())], icons: false }),
        markdownText(),
        live(() => latest.current.resolve),
        EditorView.lineWrapping,
        EditorState.tabSize.of(2),
        EditorView.contentAttributes.of({ 'aria-label': p.label, spellcheck: 'true', autocapitalize: 'sentences', autocorrect: 'on' }),
        p.placeholder ? placeholder(p.placeholder) : [],
        lock.current.of(EditorState.readOnly.of(!!p.busy)),
        EditorView.updateListener.of((u) => { if (u.docChanged) latest.current.onInput(u.state.doc.toString()); }),
        EditorView.domEventHandlers({
          mousedown(e, v) {
            const el = e.target as HTMLElement;
            if (el.closest('.live-tick')) {
              e.preventDefault();
              const change = v.state.readOnly ? undefined : toggleStep(v.state, v.posAtDOM(el.closest('.live-tick')!));
              if (change) v.dispatch(change);
              return true;
            }
            const href = (e.ctrlKey || e.metaKey) && el.closest<HTMLElement>('[data-href]')?.dataset.href;
            if (!href) return false;
            e.preventDefault();
            if (href.startsWith('#/')) location.hash = href;
            else if (/^https?:\/\//i.test(href)) open(href, '_blank', 'noopener,noreferrer');
            return true;
          },
          click(e) {
            // the box is redrawn from the text, never by the browser
            if ((e.target as HTMLElement).closest('.live-tick')) e.preventDefault();
            return false;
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
    const v = new EditorView({ state, parent: host.current! });
    view.current = v;
    if (p.autoFocus) v.focus();
    if (p.insert) p.insert.current = (line) => {
      // on lines of its own, after the one being written
      const at = v.state.doc.lineAt(v.state.selection.main.head);
      const text = `${at.text.trim() ? '\n\n' : ''}${line}\n\n`;
      v.dispatch({ changes: { from: at.to, insert: text }, selection: { anchor: at.to + text.length }, scrollIntoView: true, userEvent: 'input' });
    };
    return () => { v.destroy(); view.current = null; if (p.insert) p.insert.current = null; };
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: lock.current.reconfigure(EditorState.readOnly.of(!!props.busy)) });
  }, [props.busy]);

  return (
    <>
      <div ref={host} class="input live-text note-body" />
      <div class="live-bar"><div class="live-tools" role="toolbar" aria-label="Formatting">
        {TOOLS.map(([icon, label, run]) => (
          <button type="button" key={label} class="btn btn-quiet btn-icon" aria-label={label} title={label} disabled={props.busy}
            // the text keeps the focus, and the phone its keyboard
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { const v = view.current; if (v) { v.focus(); run(v); } }}>
            {icon.length === 1 ? <span class={`live-tool-${icon}`} aria-hidden="true">{icon}</span> : <Icon name={icon as IconName} size={17} />}
          </button>
        ))}
      </div>{props.children}</div>
    </>
  );
}

/** Tab moves a list item. Anywhere else it leaves the editor, as in any form. */
function inList(v: EditorView): boolean {
  return /^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(v.state.doc.lineAt(v.state.selection.main.head).text);
}
