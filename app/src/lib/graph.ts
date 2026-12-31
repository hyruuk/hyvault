// Graph data for the Graphe view: every note of the snapshot, written links
// computed from the snapshot (always current), similarity edges and themes
// from knowledge/graph.json and themes.json when they exist.

import { pairKey } from '../../shared/refused';
import { researchThemeIds, themesOfNote, type Knowledge } from './knowledge';
import { kindOf, noteTitleOf, type NoteIndex } from './links';

export interface GNode {
  id: string;
  title: string;
  kind: string;
  /** the theme that places and colours it */
  theme?: string;
  /** every theme it is in, `theme` first */
  themes: string[];
  /** number of written links (both directions) */
  links: number;
  /** number of similarity edges */
  similar: number;
  /** written links + half the similarity edges: drives the size */
  degree: number;
  /** a personal note: by its kind and folder, or in a clustered theme that is not a research theme */
  personal: boolean;
  // set by the force engine
  x?: number;
  y?: number;
}

export interface GLink {
  source: string | GNode;
  target: string | GNode;
  kind: 'link' | 'similar';
  weight: number;
}

export interface GraphData {
  nodes: GNode[];
  links: GLink[];
  /** themes present, in themes.json order; `personal` when all their notes are */
  themes: Array<{ id: string; label: string; count: number; personal: boolean }>;
  /** false when knowledge/graph.json is missing (written links only) */
  computed: boolean;
}

export function buildGraph(index: NoteIndex, k: Knowledge): GraphData {
  // the nightly job's choice first, when themes.json still has it
  const chosen = new Map((k.graph?.nodes ?? []).map((n) => [n.id, n.theme]));
  const listed = themesOfNote(k);
  const themesOf = (path: string): string[] => {
    const ids = (listed.get(path) ?? []).map((t) => t.id);
    const first = chosen.get(path);
    if (!first) return ids;
    return ids.length && !ids.includes(first) ? ids : [first, ...ids.filter((id) => id !== first)];
  };

  const research = researchThemeIds(k, index);
  const clustered = new Set((k.themes ?? []).filter((t) => !t.tag).map((t) => t.id));
  const personal = (path: string, kind: string, theme?: string) => (theme && clustered.has(theme) ? !research.has(theme) : kind === 'personal' || path.startsWith('admin/'));
  const nodes = new Map<string, GNode>();
  for (const n of index.notes) {
    const themes = themesOf(n.path);
    const theme = themes[0];
    nodes.set(n.path, { id: n.path, title: noteTitleOf(n), kind: kindOf(n), theme, themes, links: 0, similar: 0, degree: 0, personal: personal(n.path, kindOf(n), theme) });
  }

  const links: GLink[] = [];
  const seen = new Set<string>();
  for (const [src, targets] of index.out) {
    for (const t of targets) {
      const key = pairKey(src, t);
      if (seen.has(key) || !nodes.has(src) || !nodes.has(t)) continue;
      seen.add(key);
      links.push({ source: src, target: t, kind: 'link', weight: 1 });
      nodes.get(src)!.links++;
      nodes.get(t)!.links++;
    }
  }
  for (const e of k.graph?.edges ?? []) {
    if (e.kind !== 'similar' || e.source === e.target) continue;
    const key = pairKey(e.source, e.target);
    if (seen.has(key) || k.refused.has(key) || !nodes.has(e.source) || !nodes.has(e.target)) continue;
    seen.add(key);
    links.push({ source: e.source, target: e.target, kind: 'similar', weight: e.weight });
  }
  for (const n of nodes.values()) n.degree = n.links;
  for (const l of links) {
    if (l.kind !== 'similar') continue;
    for (const end of [l.source as string, l.target as string]) {
      nodes.get(end)!.degree += 0.5;
      nodes.get(end)!.similar++;
    }
  }

  const counts = new Map<string, number>();
  const open = new Set<string>();
  for (const n of nodes.values())
    for (const id of n.themes) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (!n.personal) open.add(id);
    }
  const themes = (k.themes ?? []).filter((t) => counts.has(t.id)).map((t) => ({ id: t.id, label: t.label, count: counts.get(t.id)!, personal: !open.has(t.id) }));
  for (const id of counts.keys()) if (!themes.some((t) => t.id === id)) themes.push({ id, label: id, count: counts.get(id)!, personal: !open.has(id) });

  return { nodes: [...nodes.values()], links, themes, computed: !!k.graph };
}

/** The first of a note's themes that is not hidden: its colour. */
export const visibleTheme = (n: GNode, hidden: Set<string>): string | undefined => n.themes.find((id) => !hidden.has(id));

/** Hidden only when all its themes are. */
export const isThemeVisible = (n: GNode, hidden: Set<string>): boolean => !n.themes.length || visibleTheme(n, hidden) !== undefined;

/** Node radius in graph units. */
export const nodeRadius = (n: GNode) => 3 + 1.7 * Math.sqrt(n.degree);

export interface GraphView {
  /** show personal notes */
  perso: boolean;
  /** hide notes without a shown edge */
  hideIsolated: boolean;
  /** similarity edges shown */
  similar: boolean;
}

/** A note without any edge of the kinds shown. */
export const isIsolated = (n: GNode, similar: boolean) => n.links === 0 && (!similar || n.similar === 0);

/** Share of notes (research ones, or all with `perso`) that have no edge at all. */
export function isolatedShare(data: GraphData, perso = false): number {
  const ns = data.nodes.filter((n) => perso || !n.personal);
  return ns.length ? ns.filter((n) => isIsolated(n, true)).length / ns.length : 0;
}

/** The nodes and links a view shows (links only between shown nodes). */
export function viewOf(data: GraphData, v: GraphView): { nodes: GNode[]; links: GLink[] } {
  const nodes = data.nodes.filter((n) => (v.perso || !n.personal) && !(v.hideIsolated && isIsolated(n, v.similar)));
  const ids = new Set(nodes.map((n) => n.id));
  const end = (e: string | GNode) => (typeof e === 'string' ? e : e.id);
  return { nodes, links: data.links.filter((l) => ids.has(end(l.source)) && ids.has(end(l.target))) };
}

/**
 * Where each theme gathers: points on a circle (biggest themes first), so
 * the notes of a theme form an island. Radius grows with the number of notes.
 */
export function themeAnchors(themes: Array<{ id: string; count: number }>, nodeCount: number): Map<string, { x: number; y: number }> {
  const m = new Map<string, { x: number; y: number }>();
  const list = [...themes].sort((a, b) => b.count - a.count);
  if (list.length <= 1) {
    if (list[0]) m.set(list[0].id, { x: 0, y: 0 });
    return m;
  }
  const r = 90 + 14 * Math.sqrt(nodeCount);
  list.forEach((t, i) => {
    const a = (2 * Math.PI * i) / list.length - Math.PI / 2;
    m.set(t.id, { x: Math.round(r * Math.cos(a)), y: Math.round(r * Math.sin(a)) });
  });
  return m;
}
