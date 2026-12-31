// Markdown → sanitised HTML (marked + DOMPurify), with two vault additions:
// - wikilinks `[[Title]]`, `[[Title|alias]]`, `[[Title#heading]]`: a link to
//   the note when the resolver knows it, a muted span otherwise (links inside
//   code stay code: they are a marked extension, not a text replacement);
// - "📎 Attachment kept in <place>: <path>" lines, in English or French (for
//   attachments kept out of the repo) as a quiet file chip.

import DOMPurify from 'dompurify';
import { Marked, type TokenizerAndRendererExtension, type Tokens } from 'marked';
import { isPicture, pictureIn } from '../../shared/paths';
import { parseWikilink } from './links';

/** A resolved link: a label, and an href when it can be followed. */
export interface LinkTarget {
  label?: string;
  href?: string;
  missing?: boolean;
  /** a done or dropped task: shown muted */
  quiet?: boolean;
}
export type LinkInfo = string | LinkTarget | undefined;
export type Resolver = (target: string) => LinkInfo;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// the resolver of the render in progress (marked renders synchronously)
let current: Resolver = () => undefined;
let file = '';

interface WikiToken extends Tokens.Generic {
  inner: string;
  embed: boolean;
}

const wikilink: TokenizerAndRendererExtension = {
  name: 'wikilink',
  level: 'inline',
  start: (src) => src.match(/!?\[\[/)?.index,
  tokenizer(src) {
    const m = /^(!?)\[\[([^[\]\n]+?)\]\]/.exec(src);
    if (m) return { type: 'wikilink', raw: m[0], inner: m[2], embed: m[1] === '!' } as WikiToken;
    return undefined;
  },
  renderer(token) {
    const t = token as WikiToken;
    const l = parseWikilink(t.inner, t.embed);
    // `![[attachments/…/photo.jpg]]`: a bare file name says nothing about its folder
    if (l.embed && l.target.includes('/') && isPicture(l.target)) return `<img src="/${escapeHtml(encodeURI(l.target))}" alt="${escapeHtml(l.alias ?? '')}">`;
    if (l.embed) return `<span class="embed">${clip}${escapeHtml(l.alias ?? l.target)}</span>`;
    const info = current(l.target);
    const target: LinkTarget = typeof info === 'string' ? { label: info } : (info ?? {});
    const label = l.alias ?? target.label ?? (l.heading && l.target ? `${l.target} › ${l.heading}` : l.target || l.heading || '');
    if (target.href && !target.missing) {
      return `<a class="wikilink${target.quiet ? ' is-quiet' : ''}" href="${escapeHtml(target.href + (l.heading ? '#' + encodeURIComponent(l.heading) : ''))}">${escapeHtml(label)}</a>`;
    }
    const cls = target.missing ? 'wikilink is-missing' : 'wikilink';
    const title = target.missing ? ` title="${escapeHtml(`No note called “${l.target}”`)}"` : '';
    return `<span class="${cls}" data-target="${escapeHtml(l.target)}"${title}>${escapeHtml(label)}</span>`;
  },
};

const clip =
  '<svg class="clip" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/></svg>';

const ATTACH_RE = /^ {0,3}📎\s*(?:Attachment kept in|Pièce jointe conservée dans) ([^:\n]+?)\s*:\s*([^\n]+?)\s*(?:\n|$)/;

const attachment: TokenizerAndRendererExtension = {
  name: 'attachment',
  level: 'block',
  start: (src) => src.match(/^ {0,3}📎/m)?.index,
  tokenizer(src) {
    const m = ATTACH_RE.exec(src);
    if (m) return { type: 'attachment', raw: m[0], place: m[1], path: m[2] } as Tokens.Generic;
    return undefined;
  },
  renderer(token) {
    const path = String(token.path);
    const at = path.lastIndexOf('/');
    const name = at < 0 ? path : path.slice(at + 1);
    const dir = at < 0 ? '' : path.slice(0, at);
    return `<div class="attachment" title="${escapeHtml(path)}">${clip}<span class="attachment-name">${escapeHtml(name)}</span><span class="attachment-where">in ${escapeHtml(String(token.place))}${dir ? ` · ${escapeHtml(dir)}` : ''}</span></div>\n`;
  },
};

const md = new Marked({ gfm: true, breaks: true, extensions: [wikilink, attachment] });

const CLASSES = new Set(['wikilink', 'is-quiet', 'is-missing', 'embed', 'clip', 'attachment', 'attachment-name', 'attachment-where']);

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  // A note may come from the web: it wears only the classes written above, never those of the page.
  const worn = node.getAttribute('class');
  if (worn !== null) {
    const kept = worn.split(/\s+/).filter((name) => CLASSES.has(name)).join(' ');
    if (kept) node.setAttribute('class', kept);
    else node.removeAttribute('class');
  }
  if (node.tagName === 'IMG') {
    node.removeAttribute('data-picture');
    const src = node.getAttribute('src') ?? '';
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(src)) return;
    // Kept in the vault: the page reads it by itself (lib/photo.ts).
    const path = pictureIn(file, src);
    node.removeAttribute('src');
    node.removeAttribute('srcset');
    if (path) node.setAttribute('data-picture', path);
    return;
  }
  if (node.tagName !== 'A') return;
  const href = node.getAttribute('href') ?? '';
  if (/^https?:/i.test(href)) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
    return;
  }
  if (!href || /^(?:[a-z][\w+.-]*:|\/\/|#\/)/i.test(href)) return;
  const [path, heading] = href.split('#');
  try {
    const target = current(decodeURIComponent(path));
    if (typeof target === 'object' && target?.href?.startsWith('#/')) {
      node.setAttribute('href', target.href + (heading ? '#' + encodeURIComponent(decodeURIComponent(heading)) : ''));
      return;
    }
  } catch {
    // Invalid percent encoding in an imported link.
  }
  if (/\.md$/i.test(path) || !path) {
    node.removeAttribute('href');
    node.setAttribute('class', 'wikilink is-missing');
  }
});

// DOMPurify's default list plus zotero: (links into the local Zotero library)
const URI_OK = /^(?:(?:(?:f|ht)tps?|mailto|tel|zotero):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i;

/**
 * `resolve` turns a wikilink target into a label (e.g. task slug → title) or
 * a {label, href, missing} link. `path` is the file the text comes from.
 */
export function renderMarkdown(text: string, resolve: Resolver = () => undefined, path = ''): string {
  current = resolve;
  file = path;
  try {
    const html = md.parse(text, { async: false }) as string;
    return DOMPurify.sanitize(html, {
      ADD_ATTR: ['target'], ALLOWED_URI_REGEXP: URI_OK,
      // Nor does it cover the page or look like a part of it.
      FORBID_TAGS: ['style', 'form', 'button', 'dialog'], FORBID_ATTR: ['style', 'id', 'popover', 'popovertarget', 'popovertargetaction'],
    });
  } finally {
    current = () => undefined;
  }
}
