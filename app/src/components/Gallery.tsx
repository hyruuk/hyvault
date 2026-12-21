import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ideaFor, scene } from '../../shared/scene';
import type { Item } from '../../shared/types';
import { defaultWidgetSettings, explanations, views } from '../../shared/widget';
import { fileHref, fileTitle } from '../lib/data';
import { readKnowledge } from '../lib/knowledge';
import { useStore } from '../store';
import { Drawing } from './Drawing';
import { Horizon } from './Horizon';
import './gallery.css';

type View = Exclude<keyof typeof views, 'tasks'>;
const all = (Object.keys(views) as (keyof typeof views)[]).filter(key => key !== 'tasks');
const intervals = [0, 15, 30, 60, 300];
const key = 'hyvault.gallery.v1';
interface Settings { view: View; seconds: number; cycle: View[] }

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (all.includes(saved?.view) && intervals.includes(saved.seconds) && Array.isArray(saved.cycle)) {
      const cycle = all.filter(id => saved.cycle.includes(id));
      if (cycle.length) return { view: saved.view, seconds: saved.seconds, cycle };
    }
  } catch { /* Storage is optional. */ }
  return { view: 'zen', seconds: 0, cycle: all };
}

function step(view: View, cycle: View[], by: number): View {
  const pos = cycle.indexOf(view);
  if (pos < 0) return by > 0 ? cycle[0] : cycle[cycle.length - 1];
  return cycle[(pos + by + cycle.length) % cycle.length];
}

function Art({ view, items, today }: { view: View; items: Item[]; today: string }) {
  const raw = useStore().snap!.knowledge;
  const knowledge = useMemo(() => readKnowledge(raw), [raw]);
  const drawing = useMemo(() => scene(items, { ...defaultWidgetSettings, view }, today,
    knowledge.graph?.edges, knowledge.refused, knowledge.themes ?? []), [items, view, today, knowledge]);
  const note = view === 'idea' ? ideaFor(items, today) : undefined;
  if (!drawing) return null;
  const route = drawing.graph ? 'graph' : drawing.route;
  return <div class="gallery-art" title={explanations[view]}>
    <Drawing drawing={drawing} theme="midnight" />
    <div class="gallery-caption">
      {note ? <a href={fileHref(note)}>{fileTitle(note)} ↗</a>
        : route && route !== 'today' && route !== 'idea'
          ? <a href={`#/${route}`}>{drawing.label} ↗</a> : drawing.label}
    </div>
  </div>;
}

export function Gallery({ items, today, done }: { items: Item[]; today: string; done: Item[] }) {
  const [settings, setSettings] = useState(load);
  const { cycle, seconds } = settings;
  const fromIdea = location.hash === '#/today/idea';
  const [view, setView] = useState<View>(fromIdea ? 'idea' : settings.view);
  const [editing, setEditing] = useState(false);
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    setView(fromIdea ? 'idea' : settings.view);
  }, [fromIdea]);
  const save = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep in memory. */ }
  };
  const show = (id: View) => {
    setView(id);
    save({ view: id });
    if (fromIdea && id !== 'idea') location.hash = '#/today';
  };
  useEffect(() => {
    if (!seconds || reduced || editing || fromIdea) return;
    const timer = setInterval(() => {
      const el = stage.current;
      if (!el || document.hidden || el.matches(':focus-within') || el.querySelector('.progress-detail') ||
          (matchMedia('(hover: hover)').matches && el.matches(':hover'))) return;
      setView(current => step(current, cycle, 1));
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [seconds, reduced, editing, fromIdea, cycle, view]);

  return <section class="gallery" aria-label="Dashboard views">
    <div ref={stage} class="gallery-stage" key={view}>
      {view === 'zen' ? <Horizon items={items} today={today} done={done} />
        : <Art view={view} items={items} today={today} />}
    </div>
    <div class="gallery-controls">
      <button type="button" aria-label="Previous view" onClick={() => show(step(view, cycle, -1))}>‹</button>
      <select title={explanations[view]} aria-label="Dashboard view" value={view} onChange={e => show(e.currentTarget.value as View)}>
        {all.map(id => <option key={id} value={id}>{views[id]}</option>)}
      </select>
      <button type="button" aria-label="Next view" onClick={() => show(step(view, cycle, 1))}>›</button>
      <button type="button" class="gallery-settings" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {seconds && !reduced && !fromIdea ? `Rotate · ${seconds}s` : 'Rotate'}
      </button>
    </div>
    {editing && <div class="gallery-options">
      <label>On this browser
        <select value={seconds} onChange={e => save({ seconds: Number(e.currentTarget.value), view })}>
          {intervals.map(t => <option key={t} value={t}>{!t ? 'Manual' : t < 60 ? `Every ${t} seconds` : t === 60 ? 'Every minute' : 'Every 5 minutes'}</option>)}
        </select>
      </label>
      <div class="gallery-picks">
        {all.map(id => <label key={id}>
          <input type="checkbox" checked={cycle.includes(id)} disabled={cycle.length === 1 && cycle.includes(id)}
            onChange={() => save({ cycle: all.filter(v => v === id ? !cycle.includes(v) : cycle.includes(v)) })}/>
          {views[id]}
        </label>)}
      </div>
      {reduced ? <p>Reduced motion is on. Use the arrows to switch views.</p>
        : fromIdea ? <p><a href="#/today">Return to Today</a> to resume rotation.</p>
        : <p>Rotation pauses while you explore a view.</p>}
      <button type="button" onClick={() => setEditing(false)}>Done</button>
    </div>}
  </section>;
}
