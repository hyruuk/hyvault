// Frontmatter: parse, patch and serialise Markdown files with a YAML header.
// Shared by the Pages Functions and the front end (no Node or DOM APIs).
//
// Patching goes through the `yaml` Document API so that untouched keys keep
// their formatting, comments and order; new keys are inserted at the position
// the type's canonical order gives them (close to the AGENTS.md examples).

import { Document, isMap, isSeq, parseDocument, visit, type Pair, type YAMLMap } from 'yaml';

export type Frontmatter = Record<string, unknown>;
export type FrontmatterPatch = Record<string, unknown>; // null or undefined value = delete key

export interface ParsedFile {
  fm: Frontmatter;
  body: string;
  /** set when the YAML header could not be parsed */
  error?: string;
}

const TO_STRING = { lineWidth: 0, flowCollectionPadding: false } as const;

/** Key order per type; keys not listed go after the listed ones, in file order. */
export const KEY_ORDER: Record<string, string[]> = {
  task: ['type', 'title', 'status', 'project', 'priority', 'due', 'scheduled', 'recurrence', 'waiting_on', 'follow_up', 'after', 'proposed', 'picked', 'done', 'dropped', 'created', 'updated', 'source', 'tags'],
  capture: ['type', 'created', 'updated', 'source', 'hint', 'tags'],
  note: ['type', 'kind', 'id', 'title', 'project', 'created', 'updated', 'source', 'author', 'tags', 'citekey', 'doi', 'url', 'zotero', 'migrated_from'],
  project: ['type', 'title', 'status', 'area', 'summary', 'links', 'status_note', 'created', 'updated', 'source', 'tags'],
  journal: ['type', 'date', 'created', 'updated', 'source', 'tags', 'migrated_from'],
  handoff: ['type', 'from', 'to', 'subject', 'status', 'reply_to', 'created', 'updated', 'source', 'tags'],
  brief: ['type', 'kind', 'date', 'proposed', 'created', 'updated', 'source', 'tags'],
  watch: ['type', 'title', 'kind', 'schedule', 'status', 'owner', 'last_run', 'next_run', 'created', 'updated', 'source', 'tags'],
};
const GENERIC_ORDER = ['type', 'title', 'kind', 'status', 'created', 'updated', 'source', 'tags'];

function orderFor(type: unknown): string[] {
  return (typeof type === 'string' && KEY_ORDER[type]) || GENERIC_ORDER;
}

/** Split a file into its raw YAML header and body. */
export function splitFile(text: string): { raw: string | null; body: string } {
  const t = text.startsWith('\ufeff') ? text.slice(1) : text;
  const first = t.match(/^---[ \t]*\r?\n/);
  if (!first) return { raw: null, body: t };
  let pos = first[0].length;
  // the header may be empty: "---\n---\n"
  const re = /^(---|\.\.\.)[ \t]*$/gm;
  re.lastIndex = pos;
  const close = re.exec(t);
  if (!close || (close.index !== pos && t[close.index - 1] !== '\n')) return { raw: null, body: t };
  const raw = t.slice(pos, close.index).replace(/\r?\n$/, '');
  pos = close.index + close[0].length;
  if (t[pos] === '\r') pos++;
  if (t[pos] === '\n') pos++;
  return { raw, body: t.slice(pos) };
}

export function parseFile(text: string): ParsedFile {
  const { raw, body } = splitFile(text);
  if (raw === null) return { fm: {}, body };
  const doc = parseDocument(raw);
  if (doc.errors.length) return { fm: {}, body, error: doc.errors[0].message };
  const js = doc.toJS() as unknown;
  if (js === null || js === undefined) return { fm: {}, body };
  if (typeof js !== 'object' || Array.isArray(js)) return { fm: {}, body, error: 'frontmatter is not a mapping' };
  return { fm: js as Frontmatter, body };
}

function flowSeqs(doc: Document) {
  visit(doc, {
    Seq(_, node) {
      node.flow = true;
    },
  });
}

function keyOf(pair: Pair): string {
  const k = pair.key as { value?: unknown } | string;
  return typeof k === 'object' && k !== null ? String(k.value) : String(k);
}

function joinFile(yamlText: string, body: string): string {
  const head = yamlText.trimEnd();
  return `---\n${head ? head + '\n' : ''}---\n${body}`;
}

/** Serialise a new file: keys in canonical order, lists in flow style. */
export function serializeFile(fm: Frontmatter, body = ''): string {
  const order = orderFor(fm.type);
  const keys = Object.keys(fm).filter((k) => fm[k] !== undefined && fm[k] !== null);
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i === -1 ? order.length : i;
  };
  keys.sort((a, b) => rank(a) - rank(b)); // stable: unknown keys keep insertion order
  const ordered: Frontmatter = {};
  for (const k of keys) ordered[k] = fm[k];
  const doc = new Document(ordered);
  flowSeqs(doc);
  return joinFile(doc.toString(TO_STRING), normaliseBody(body));
}

function normaliseBody(body: string): string {
  if (!body.trim()) return '';
  return body.endsWith('\n') ? body : body + '\n';
}

/**
 * Apply a frontmatter patch (null/undefined deletes a key) and optionally a
 * new body to a file, keeping everything else as it was.
 */
export function patchFile(text: string, patch: FrontmatterPatch = {}, body?: string): string {
  const { raw, body: oldBody } = splitFile(text);
  const doc = raw === null ? new Document({}) : parseDocument(raw);
  if (doc.errors.length) throw new Error(`cannot patch: ${doc.errors[0].message}`);
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as unknown as typeof doc.contents;
  const map = doc.contents as unknown as YAMLMap;
  const type = patch.type ?? (map.get('type') as unknown);
  const order = orderFor(type);
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i === -1 ? Infinity : i;
  };

  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) {
      map.delete(key);
      continue;
    }
    const node = doc.createNode(value);
    if (isSeq(node)) node.flow = true;
    if (map.has(key)) {
      map.set(key, node);
      continue;
    }
    const pair = doc.createPair(key, node) as Pair;
    const r = rank(key);
    let at = map.items.length;
    if (r !== Infinity) {
      // after the last existing key that comes before this one
      at = 0;
      map.items.forEach((p, i) => {
        if (rank(keyOf(p as Pair)) < r) at = i + 1;
      });
    }
    map.items.splice(at, 0, pair);
  }

  const yamlText = map.items.length ? doc.toString(TO_STRING) : '';
  return joinFile(yamlText, body === undefined ? oldBody : normaliseBody(body));
}

/** Apply a patch to a plain object (front-end optimistic updates). */
export function applyPatch(fm: Frontmatter, patch: FrontmatterPatch): Frontmatter {
  const out: Frontmatter = { ...fm };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}
