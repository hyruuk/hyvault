import { selectionRevision } from '../../shared/points';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../api';
import { slugOf } from '../../shared/tasks';
import { galleryPoints, linkedPoint } from './galleryPoints';
import type { Item } from '../../shared/types';
import { explanations, views } from '../../shared/widget';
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

function Art({ view, items, today, initial }: { view: View; items: Item[]; today: string; initial:number }) {
  const raw = useStore().snap!.knowledge;
  const knowledge = useMemo(() => readKnowledge(raw), [raw]);
  const {drawing,points,note} = useMemo(() => galleryPoints(view,items,today,knowledge),[view,items,today,knowledge]);
  const [picked,pick] = useState(() => points[initial] ? initial : -1);
  const [hover,hint] = useState(-1);
  const active = points[hover] ?? points[picked];
  const detail = points[picked];
  if (!drawing) return null;
  const route = drawing.graph ? 'graph' : drawing.route;
  const nearest = (event: MouseEvent, svg: SVGSVGElement) => {
    const matrix = svg.getScreenCTM();
    if (!matrix) return -1;
    const pos = new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    if (view==='orbits') {
      const planets=svg.previousElementSibling?.querySelectorAll<SVGGElement>('.planet');
      if (planets?.length) {
        const distances=Array.from(planets,g=>{
          const dot=g.querySelector('circle')!;
          const pt=new DOMPoint(dot.cx.baseVal.value,dot.cy.baseVal.value).matrixTransform(g.getScreenCTM()!);
          return Math.hypot(pt.x-event.clientX,pt.y-event.clientY);
        });
        return distances.indexOf(Math.min(...distances));
      }
    }
    const distances = points.map(p=>Math.hypot(pos.x-p.x,
      ['week','tide','garden','universe','idea'].includes(view) ? 0 : pos.y-p.y));
    return distances.indexOf(Math.min(...distances));
  };
  return <div class="gallery-art" data-view={view}>
    <div class="gallery-picture">
      <Drawing drawing={drawing} theme="midnight" view={view} selected={hover>=0 ? hover : picked} />
      {points.length>0 && <svg viewBox="0 0 360 108" class="gallery-hit" aria-hidden="true"
        onPointerMove={e=>{ if(e.pointerType!=='touch') hint(nearest(e,e.currentTarget)); }}
        onPointerLeave={()=>hint(-1)}
        onClick={e=>{ const next=nearest(e,e.currentTarget); pick(next===picked ? -1 : next); }}>
        <rect width="360" height="108" fill="transparent"/>
        {active && view!=='orbits' && <circle cx={active.x} cy={active.y} r={view==='heatmap'?8:12} stroke="#ffd6ba" fill="#ffd6ba18" stroke-width=".85"/>}
      </svg>}
    </div>
    <div class="gallery-caption">
      <span>{active?.label ?? (note ? <a href={fileHref(note)}>{fileTitle(note)} ↗</a>
        : route && route !== 'today' && route !== 'idea'
          ? <a href={`#/${route}`}>{drawing.label} ↗</a> : drawing.label)}</span>
      {view==='tree' && <a href="#/notes/reading">Reading notes ↗</a>}
      {points.length>0 && <select aria-label={'Explore '+views[view]} value={detail ? picked : -1}
        onChange={e=>pick(Number(e.currentTarget.value))}>
        <option value={-1}>Explore</option>
        {points.map((p,i)=><option value={i} key={i}>{p.label}</option>)}
      </select>}
    </div>
    {detail && <div class="progress-detail" aria-live="polite">
      <button type="button" class="close-progress" onClick={()=>pick(-1)}>Close</button>
      <strong>{detail.label}</strong>
      <p>{explanations[view]}</p>
      {detail.links.length>0 && <ul>{detail.links.map(item=><li key={item.path}>
        <a href={fileHref(item)}>{item.type==='note' && item.fm.title ? String(item.fm.title) : fileTitle(item)} ↗</a>
      </li>)}</ul>}
    </div>}
  </div>;
}

export function Gallery({ items, today, done }: { items: Item[]; today: string; done: Item[] }) {
  const [settings, setSettings] = useState(load);
  const { cycle, seconds } = settings;
  const {view:linked,point} = linkedPoint(location.hash);
  const head = useStore().snap!.sha;
  const token = new URLSearchParams(location.hash.split('?')[1]).get('r');
  const [checked,verify] = useState<{key:string;ok:boolean}>();
  const checkKey = head+'/'+today+'/'+token;
  useEffect(()=>{
    if (token===null || point<0) return;
    let live=true;
    selectionRevision(head,today).then(value=>{if(live) verify({key:checkKey,ok:value===token});})
      .catch(()=>{if(live) verify({key:checkKey,ok:false});});
    return ()=>{live=false;};
  },[head,today,token,point]);
  const valid = token===null || (checked?.key===checkKey && checked.ok);
  const stale = point>=0 && checked?.key===checkKey && !checked.ok;
  const wantsFilter = valid && point>=0 && linked && ['orbits','garden','zen','heatmap','week','tide','idea'].includes(linked);
  // Hidden tasks may alter the planet order and the matching details.
  const [filter,setFilter] = useState<{hidden:string[]; failed?:boolean}>();
  useEffect(()=>{
    if (!wantsFilter) return;
    let live=true;
    setFilter(undefined);
    api.widgetSettings().then(({settings})=>{
      if (live) setFilter({hidden:settings.hidden});
    }).catch(()=>{ if (live) setFilter({hidden:[],failed:true}); });
    return ()=>{live=false;};
  },[wantsFilter,linked]);
  const filtered = useMemo(()=>!wantsFilter || !filter ? items :
    items.filter(t=>t.type!=='task' || !filter.hidden.includes(slugOf(t.path))),[items,wantsFilter,filter]);
  const initial = !valid || (wantsFilter && (!filter || filter.failed)) ? -1 : point;
  const [view, setView] = useState<View>(linked ?? settings.view);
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
    setView(linked ?? settings.view);
  }, [linked]);
  const save = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep in memory. */ }
  };
  const show = (id: View) => {
    setView(id);
    save({ view: id });
    if (linked && id !== linked) location.hash = '#/today';
  };
  useEffect(() => {
    if (!seconds || reduced || editing || linked) return;
    const timer = setInterval(() => {
      const el = stage.current;
      if (!el || document.hidden || el.matches(':focus-within') || el.querySelector('.progress-detail') ||
          (matchMedia('(hover: hover)').matches && el.matches(':hover'))) return;
      setView(current => step(current, cycle, 1));
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [seconds, reduced, editing, linked, cycle, view]);

  return <section class="gallery" aria-label="Dashboard views">
    <div ref={stage} class="gallery-stage" key={view+":"+initial}>
      {stale && <p role="status">The vault has changed since your last widget sync. Choose a point here or refresh the widget.</p>}
      {wantsFilter && filter?.failed && <p role="status">Could not match the widget selection. Choose a point to explore.</p>}
      {view === 'zen' ? <Horizon items={filtered} today={today} done={done} initial={initial} />
        : <Art view={view} items={filtered} today={today} initial={initial} />}
    </div>
    <div class="gallery-controls">
      <button type="button" aria-label="Previous view" onClick={() => show(step(view, cycle, -1))}>‹</button>
      <select title={explanations[view]} aria-label="Dashboard view" value={view} onChange={e => show(e.currentTarget.value as View)}>
        {all.map(id => <option key={id} value={id}>{views[id]}</option>)}
      </select>
      <button type="button" aria-label="Next view" onClick={() => show(step(view, cycle, 1))}>›</button>
      <button type="button" class="gallery-settings" aria-expanded={editing} onClick={() => setEditing(!editing)}>
        {seconds && !reduced && !linked ? `Rotate · ${seconds}s` : 'Rotate'}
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
        : linked ? <p><a href="#/today">Return to Today</a> to resume rotation.</p>
        : <p>Rotation pauses while you explore a view.</p>}
      <button type="button" onClick={() => setEditing(false)}>Done</button>
    </div>}
  </section>;
}
