// Graphe: every note as a point, coloured by theme, sized by its links.
// Solid lines are links written in the notes; dotted lines join notes close
// in meaning (knowledge/graph.json). force-graph is loaded only here.
//
// #/graph/<note path> centres on a note; #/graph/theme:<id> shows one theme.

import type ForceGraphType from 'force-graph';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { PageHeader, ThemeDot, useDark } from '../components/ui';
import { themeColor, withAlpha } from '../lib/color';
import { noteIndex } from '../lib/data';
import { buildGraph, isolatedShare, isThemeVisible, nodeRadius, themeAnchors, viewOf, visibleTheme, type GLink, type GNode } from '../lib/graph';
import { readKnowledge } from '../lib/knowledge';
import { KIND_ONE, noteHref } from '../lib/links';
import { fold } from '../lib/search';
import { useStore } from '../store';

type FG = ForceGraphType<GNode, GLink>;

interface Look {
  dark: boolean;
  bg: string;
  text: string;
  muted: string;
  line: string;
  faint: string;
  colors: Map<string, string>;
}

const endId = (e: string | GNode) => (typeof e === 'string' ? e : e.id);
const canHover = () => typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches;

// what the user hid stays hidden for the session
const memory: { hidden: Set<string>; similar: boolean; perso: boolean; isolated: boolean | null } = { hidden: new Set<string>(), similar: true, perso: false, isolated: null };

/** Hide notes without links by default when they are more than this share. */
const ISOLATED_SHARE = 0.4;

export function Graph({ sub }: { sub: string }) {
  const s = useStore();
  const items = s.snap!.items;
  const knowledge = s.snap!.knowledge;
  const dark = useDark();
  const k = useMemo(() => readKnowledge(knowledge), [knowledge]);
  const data = useMemo(() => buildGraph(noteIndex(items), k), [items, k]);

  const route = decodeURIComponent(sub || '');
  const soloTheme = route.startsWith('theme:') ? route.slice(6) : '';
  const routeNote = route && !soloTheme ? route : '';

  const [hidden, setHidden] = useState<Set<string>>(() => (soloTheme ? new Set(data.themes.map((t) => t.id).filter((id) => id !== soloTheme)) : memory.hidden));
  const [similar, setSimilar] = useState(memory.similar);
  // a note or theme named in the route is always shown
  const routeNode = routeNote ? data.nodes.find((n) => n.id === routeNote) : undefined;
  const [perso, setPerso] = useState(() => memory.perso || !!routeNode?.personal || (!!soloTheme && data.themes.some((t) => t.id === soloTheme && t.personal)));
  const [hideIsolated, setHideIsolated] = useState(() => (routeNode && routeNode.links === 0 ? false : (memory.isolated ?? isolatedShare(data) > ISOLATED_SHARE)));
  const shown = useMemo(() => viewOf(data, { perso, hideIsolated, similar }), [data, perso, hideIsolated, hideIsolated && similar]);
  const legendThemes = data.themes.filter((t) => perso || !t.personal);
  const anchors = useMemo(() => themeAnchors(legendThemes, shown.nodes.length), [data, perso, shown.nodes.length]);
  const [focus, setFocus] = useState<string | null>(routeNote || null);
  const [hover, setHover] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const host = useRef<HTMLDivElement>(null);
  const fg = useRef<FG | null>(null);

  // live values read by the canvas callbacks
  const live = useRef({ hidden, similar, focus, hover, look: null as Look | null, neighbours: new Map<string, Set<string>>(), anchors: new Map<string, { x: number; y: number }>() });

  const neighbours = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of data.links) {
      const a = endId(l.source);
      const b = endId(l.target);
      if (!m.has(a)) m.set(a, new Set());
      if (!m.has(b)) m.set(b, new Set());
      m.get(a)!.add(b);
      m.get(b)!.add(a);
    }
    return m;
  }, [data]);

  const look = useMemo<Look>(() => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string, fb: string) => css.getPropertyValue(name).trim() || fb;
    const ids = [...(k.themes ?? []).map((t) => t.id), ...data.themes.map((t) => t.id)];
    const colors = new Map<string, string>();
    ids.forEach((id) => colors.has(id) || colors.set(id, themeColor(colors.size, dark)));
    return {
      dark,
      bg: v('--surface', dark ? '#0a131d' : '#fcfaf7'),
      text: v('--text', '#2a2622'),
      muted: v('--muted', '#6b635a'),
      line: v('--line-strong', '#d3ccc0'),
      faint: v('--faint', '#a59c90'),
      colors,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dark, k, data]);

  Object.assign(live.current, { hidden, similar, focus, hover, look, neighbours, anchors });

  // create the graph once
  useEffect(() => {
    let alive = true;
    let ro: ResizeObserver | undefined;
    import('force-graph')
      .then(({ default: ForceGraph }) => {
        if (!alive || !host.current) return;
        const el = host.current;
        const g = new ForceGraph<GNode, GLink>(el);
        fg.current = g;
        let fitted = false;
        g.width(el.clientWidth)
          .height(el.clientHeight)
          .backgroundColor('rgba(0,0,0,0)')
          .nodeId('id')
          .nodeLabel(() => '')
          .nodeVal((n) => nodeRadius(n) ** 2 / 16)
          .nodeRelSize(4)
          .nodeVisibility((n) => isVisible(n))
          .linkVisibility((l) => (l.kind === 'link' || live.current.similar) && isVisible(l.source as GNode) && isVisible(l.target as GNode))
          .linkColor((l) => linkColour(l))
          .linkWidth((l) => (l.kind === 'link' ? 1.2 : 0.8))
          .linkLineDash((l) => (l.kind === 'similar' ? [2, 3] : null))
          .nodeCanvasObject((n, ctx, scale) => drawNode(n, ctx, scale))
          .onRenderFramePost((ctx, scale) => drawLabels(g.graphData().nodes, ctx, scale))
          .nodePointerAreaPaint((n, color, ctx) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(n.x!, n.y!, nodeRadius(n) + 3, 0, 2 * Math.PI);
            ctx.fill();
          })
          .onNodeHover((n) => {
            el.style.cursor = n ? 'pointer' : '';
            setHover(n ? n.id : null);
          })
          .onNodeClick((n) => {
            if (canHover() || live.current.focus === n.id) location.hash = noteHref(n.id);
            else setFocus(n.id);
          })
          .onBackgroundClick(() => setFocus(null))
          .warmupTicks(140)
          .cooldownTicks(80)
          .d3VelocityDecay(0.35)
          .onEngineStop(() => {
            if (fitted) return;
            fitted = true;
            const f = live.current.focus;
            const target = f ? g.graphData().nodes.find((x) => x.id === f) : undefined;
            if (target) {
              g.centerAt(target.x, target.y, 500);
              g.zoom(2.6, 500);
            } else g.zoomToFit(500, 36, (n) => isVisible(n));
          });
        g.d3Force('charge')?.strength(-40).distanceMax(220);
        g.d3Force('center', null);
        g.d3Force('islands', islands(() => live.current.anchors, 0.12));
        g.d3Force('link')
          ?.distance((l: GLink) => (l.kind === 'link' ? 40 : 60))
          // across two themes, a link pulls less: the islands stay apart
          .strength((l: GLink) => {
            const same = (l.source as GNode).theme === (l.target as GNode).theme;
            return (l.kind === 'link' ? 0.5 : 0.12 * l.weight) * (same ? 1 : 0.25);
          });
        g.graphData(cloneData());
        ro = new ResizeObserver(() => g.width(el.clientWidth).height(el.clientHeight));
        ro.observe(el);
        setReady(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      ro?.disconnect();
      fg.current?._destructor();
      fg.current = null;
    };
  }, []);

  // new data (a refresh) or another view: keep positions of known nodes
  const firstView = useRef(true);
  useEffect(() => {
    const g = fg.current;
    if (!g) return;
    const old = new Map(g.graphData().nodes.map((n) => [n.id, n]));
    const next = cloneData();
    for (const n of next.nodes) {
      const o = old.get(n.id);
      if (o) Object.assign(n, { x: o.x, y: o.y });
    }
    g.graphData(next);
    if (firstView.current) firstView.current = false;
    else setTimeout(() => fg.current?.zoomToFit(500, 36, (n) => isVisible(n)), 700);
  }, [shown, ready]);

  // repaint when what the callbacks read changes
  useEffect(() => {
    const g = fg.current;
    if (!g) return;
    g.linkColor(g.linkColor());
    g.nodeVisibility(g.nodeVisibility());
  }, [hidden, similar, focus, hover, look, ready]);

  // a note named in the route
  useEffect(() => {
    if (routeNote) setFocus(routeNote);
  }, [routeNote]);

  function cloneData() {
    return { nodes: shown.nodes.map((n) => ({ ...n })), links: shown.links.map((l) => ({ ...l, source: endId(l.source), target: endId(l.target) })) };
  }
  function isVisible(n: GNode | string): boolean {
    return typeof n === 'string' || isThemeVisible(n, live.current.hidden);
  }
  function lit(id: string): boolean | null {
    const center = live.current.hover ?? live.current.focus;
    if (!center) return null;
    return id === center || !!live.current.neighbours.get(center)?.has(id);
  }
  function linkColour(l: GLink): string {
    const L = live.current.look!;
    const center = live.current.hover ?? live.current.focus;
    const a = endId(l.source);
    const b = endId(l.target);
    const on = center ? a === center || b === center : null;
    const base = l.kind === 'link' ? (L.dark ? 0.5 : 0.75) : L.dark ? 0.35 : 0.5;
    const alpha = on === null ? base : on ? 1 : base * 0.25;
    return withAlpha(l.kind === 'link' ? hexOf(L.line, L.dark) : hexOf(L.faint, L.dark), alpha);
  }
  function drawNode(n: GNode, ctx: CanvasRenderingContext2D, scale: number) {
    const L = live.current.look!;
    const r = nodeRadius(n);
    const on = lit(n.id);
    const theme = visibleTheme(n, live.current.hidden);
    const colour = (theme && L.colors.get(theme)) || L.faint;
    ctx.globalAlpha = on === false ? 0.22 : 1;
    ctx.beginPath();
    ctx.arc(n.x!, n.y!, r, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.fill();
    if (n.id === live.current.focus || n.id === live.current.hover) {
      ctx.lineWidth = 2 / scale;
      ctx.strokeStyle = L.text;
      ctx.stroke();
    } else {
      ctx.lineWidth = 1 / scale;
      ctx.strokeStyle = L.bg;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Names of the notes, the most linked first. One that would cover another name is left out until you zoom in. */
  function drawLabels(nodes: GNode[], ctx: CanvasRenderingContext2D, scale: number) {
    const L = live.current.look!;
    const main = live.current.hover ?? live.current.focus;
    const rank = (n: GNode) => (n.id === main ? 1e6 : lit(n.id) ? 1e3 : 0) + n.degree;
    const placed: Array<[number, number, number, number]> = [];
    const size = Math.max(10.5, Math.min(13, 12 * Math.sqrt(scale))) / scale;
    const gap = 3 / scale;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    for (const n of nodes.filter((x) => isVisible(x) && lit(x.id) !== false).sort((a, b) => rank(b) - rank(a))) {
      ctx.font = `${n.id === main ? 600 : 450} ${size}px "Geist Variable", system-ui, sans-serif`;
      const most = scale > 2.2 ? 42 : 28;
      const label = n.title.length > most && n.id !== main ? n.title.slice(0, most - 2).trimEnd() + '…' : n.title;
      const y = n.y! + nodeRadius(n) + gap;
      const half = ctx.measureText(label).width / 2 + gap;
      const box: [number, number, number, number] = [n.x! - half, y - gap, n.x! + half, y + size + gap];
      if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      placed.push(box);
      ctx.lineWidth = 3.5 / scale;
      ctx.strokeStyle = L.bg;
      ctx.strokeText(label, n.x!, y);
      ctx.fillStyle = lit(n.id) ? L.text : L.muted;
      ctx.fillText(label, n.x!, y);
    }
  }

  const toggleTheme = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    memory.hidden = next;
    setHidden(next);
  };
  const showAll = () => {
    memory.hidden = new Set();
    setHidden(new Set());
  };
  const goTo = (q: string) => {
    const f = fold(q.trim());
    if (!f || !fg.current) return;
    const nodes = fg.current.graphData().nodes;
    const n = nodes.find((x) => fold(x.title) === f) ?? nodes.find((x) => fold(x.title).startsWith(f)) ?? nodes.find((x) => fold(x.title).includes(f));
    if (!n) return;
    if (n.theme && !isThemeVisible(n, hidden)) toggleTheme(n.theme);
    setFocus(n.id);
    fg.current.centerAt(n.x, n.y, 600);
    fg.current.zoom(2.8, 600);
  };

  const center = hover ?? focus;
  const centerNode = center ? data.nodes.find((n) => n.id === center) : undefined;
  const centerThemes = data.themes.filter((t) => centerNode?.themes.includes(t.id));
  const nLinks = shown.links.filter((l) => l.kind === 'link').length;
  const nSimilar = shown.links.length - nLinks;

  return (
    <div class="graph-page">
      <PageHeader title="Graph" lead="Each dot is a note. Solid lines show your links. Dotted lines connect related notes." />
      {!data.computed && <p class="notice notice-soft">Only your own links are visible until the first analysis runs.</p>}
      <div class="graph-tools">
        <form
          class="search graph-search"
          onSubmit={(e) => {
            e.preventDefault();
            goTo(query);
          }}
        >
          <label class="sr-only" for="graph-q">
            Find a note in the graph
          </label>
          <svg class="icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4 4" />
          </svg>
          <input
            id="graph-q"
            class="input search-input"
            list="graph-titles"
            placeholder="Find a note…"
            value={query}
            onInput={(e) => {
              const v = (e.target as HTMLInputElement).value;
              setQuery(v);
              if (data.nodes.some((n) => n.title === v)) goTo(v);
            }}
          />
          <datalist id="graph-titles">
            {data.nodes.map((n) => (
              <option key={n.id} value={n.title} />
            ))}
          </datalist>
        </form>
        <label class="switch">
          <input
            type="checkbox"
            checked={perso}
            onChange={(e) => {
              memory.perso = (e.target as HTMLInputElement).checked;
              setPerso(memory.perso);
            }}
          />
          <span>Include personal notes</span>
        </label>
        <label class="switch">
          <input
            type="checkbox"
            checked={hideIsolated}
            onChange={(e) => {
              memory.isolated = (e.target as HTMLInputElement).checked;
              setHideIsolated(memory.isolated);
            }}
          />
          <span>Hide isolated notes</span>
        </label>
        {nSimilar > 0 && (
          <label class="switch">
            <input
              type="checkbox"
              checked={similar}
              onChange={(e) => {
                memory.similar = (e.target as HTMLInputElement).checked;
                setSimilar(memory.similar);
              }}
            />
            <span>Similarities</span>
          </label>
        )}
      </div>
      {legendThemes.length > 0 && (
        <div class="legend" role="group" aria-label="Visible themes">
          {legendThemes.map((t) => (
            <button type="button" key={t.id} class="legend-item" aria-pressed={!hidden.has(t.id)} onClick={() => toggleTheme(t.id)} title={hidden.has(t.id) ? 'Show' : 'Hide'}>
              <ThemeDot color={look.colors.get(t.id) ?? look.faint} />
              {t.label}
            </button>
          ))}
          {hidden.size > 0 && (
            <button type="button" class="link-btn legend-all" onClick={showAll}>
              Show all
            </button>
          )}
        </div>
      )}
      <div class="graph-frame">
        <div class="graph-canvas" ref={host} aria-label={`Graph of ${shown.nodes.length} notes`} role="img" />
        {!ready && !failed && (
          <div class="graph-loading">
            <span class="loading-dot" />
          </div>
        )}
        {failed && <p class="graph-loading muted">Could not load the graph.</p>}
        {centerNode && (
          <div class="graph-card">
            <p class="graph-card-kind">
              {centerThemes.map((t) => (
                <ThemeDot key={t.id} color={look.colors.get(t.id) ?? look.faint} />
              ))}
              {[KIND_ONE[centerNode.kind] ?? centerNode.kind, ...centerThemes.map((t) => t.label)].filter(Boolean).join(' · ')}
            </p>
            <a class="graph-card-title" href={noteHref(centerNode.id)}>
              {centerNode.title}
            </a>
            <p class="graph-card-meta">{centerNode.links === 0 ? 'no manual links' : centerNode.links === 1 ? '1 manual link' : `${centerNode.links} manual links`}</p>
          </div>
        )}
        <p class="graph-foot">
          {shown.nodes.length} notes · {nLinks} links{similar && nSimilar > 0 ? ` · ${nSimilar} similarities` : ''}
          {shown.nodes.length < data.nodes.length && ` · ${data.nodes.length - shown.nodes.length} hidden`}
        </p>
      </div>
    </div>
  );
}

/**
 * Each note is pulled toward its theme's anchor (forceX/forceY toward a
 * point), notes without a theme toward the centre, more gently: themes form
 * islands, and lone notes stay near the rest.
 */
function islands(anchors: () => Map<string, { x: number; y: number }>, strength: number) {
  let nodes: GNode[] = [];
  const force = (alpha: number) => {
    const a = anchors();
    for (const n of nodes) {
      const node = n as GNode & { vx?: number; vy?: number };
      const to = (n.theme && a.get(n.theme)) || { x: 0, y: 0 };
      const k = (n.theme && a.has(n.theme) ? strength : strength * 0.5) * alpha;
      node.vx = (node.vx ?? 0) + (to.x - (n.x ?? 0)) * k;
      node.vy = (node.vy ?? 0) + (to.y - (n.y ?? 0)) * k;
    }
  };
  force.initialize = (ns: GNode[]) => {
    nodes = ns;
  };
  return force;
}

/** CSS colours may come back as rgb(); withAlpha needs hex. */
function hexOf(c: string, dark: boolean): string {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  const m = c.match(/\d+/g);
  if (m && m.length >= 3)
    return `#${m
      .slice(0, 3)
      .map((x) => Number(x).toString(16).padStart(2, '0'))
      .join('')}`;
  return dark ? '#35495d' : '#d3ccc0';
}
