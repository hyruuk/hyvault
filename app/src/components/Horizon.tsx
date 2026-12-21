import { useEffect, useMemo, useState } from 'preact/hooks';
import { scenePoints } from '../../shared/points';
import { defaultWidgetSettings } from '../../shared/widget';
import { titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { fileHref, taskHref } from '../lib/data';
import { dayMonth, plural, sunRise } from '../lib/format';
import { projectHills, ridge } from '../lib/progress';

export function Horizon({ items, today, done, initial=-1 }: { items: Item[]; today: string; done: Item[]; initial?:number }) {
  const hills = useMemo(() => projectHills(items, today), [items, today]);
  const [linked] = useState(() => initial<0 ? [] :
    scenePoints('zen',items,today,[],new Set(),[],defaultWidgetSettings).points[initial]?.links.filter(t=>t.type==='project').map(t=>t.path) ?? []);
  const [selected, select] = useState(linked.length>1 ? 'group' : linked[0] ?? '');
  const [hover, setHover] = useState('');
  const [focus, setFocus] = useState('');
  const lit = hills.find((h) => h.project.path === (hover || focus || selected));
  // Hold the last position on exit so the light fades in place.
  const [center, setCenter] = useState<number>();
  useEffect(() => { if (lit) setCenter(lit.x); }, [lit]);
  const span = 720 / (hills.length || 1);
  const skyline = ridge(hills);
  const hill = hills.find((h) => h.project.path === selected);
  const daily = selected === 'today';
  const tasks = hill?.tasks ?? (daily ? done : []);
  const toggle = (path: string) => select(path === selected ? '' : path);
  const sunX = hills.length > 2 ? Math.round(hills.length * 0.74) / hills.length : 0.74;
  return (
    <section class="horizon" aria-label="Recent progress">
      <div class="landscape" aria-hidden="true">
        <div class="sun" style={{ '--rise': sunRise(done.length), left: `${sunX * 100}%` }} />
        <svg viewBox="0 0 720 140" preserveAspectRatio="none">
          <defs>
            <linearGradient id="mist" x2="0" y2="1">
              <stop stop-color="#392c38" />
              <stop offset="1" stop-color="var(--bg)" />
            </linearGradient>
            <linearGradient id="hill-light">
              <stop stop-color="white" stop-opacity="0" />
              <stop offset="0.5" stop-color="white" />
              <stop offset="1" stop-color="white" stop-opacity="0" />
            </linearGradient>
            <mask id="hill-beam" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="140">
              <rect class="hill-beam" x={-span * .66} width={span * 1.32} height="140"
                style={{ transform: `translateX(${center ?? lit?.x ?? 0}px)`, transition: center == null ? 'none' : undefined }}
                fill="url(#hill-light)" />
            </mask>
          </defs>
          <path d={skyline} fill="url(#mist)" stroke="#af879d" />
          <g class="hill-glow" opacity={lit ? 1 : 0} fill="none" stroke="#ffd6ba" mask="url(#hill-beam)">
            <path d={skyline} stroke-width="10" opacity="0.38" style={{ filter: 'blur(6px)' }} />
            <path d={skyline} stroke-width="1.5" opacity="0.85" />
          </g>
          <path d="M0 99 C94 88 142 122 240 111 S354 86 449 108 S631 87 720 105 V145 H0Z" fill="#211a23" stroke="#886d82" />
          <path d="M0 122 C100 110 121 93 238 112 S400 134 532 110 S638 100 720 120 V145 H0Z" fill="var(--bg)" stroke="#71576e" />
        </svg>
      </div>
      <div class="day-record" aria-live="polite">
        {done.length ? (
          <button type="button" onClick={() => toggle('today')} aria-expanded={daily}>
            {done.length === 1 ? 'One task completed' : `${done.length} tasks completed`}
          </button>
        ) : 'At your own pace.'}
      </div>
      {hills.map(({ project, x }) => (
        <button type="button" key={project.path} class="summit" aria-expanded={selected === project.path}
          style={{ left: `${x / 7.2}%`, width: `${100 / hills.length}%` }}
          aria-label={titleOf(project)} title={titleOf(project)}
          onPointerEnter={(e) => { if (e.pointerType !== 'touch') setHover(project.path); }}
          onPointerLeave={() => setHover('')}
          onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setFocus(project.path); }}
          onBlur={() => setFocus('')}
          onClick={() => toggle(project.path)} />
      ))}
      {hills.length > 0 && (
        <button type="button" class="progress-key" aria-expanded={selected === 'all'} onClick={() => toggle('all')}>
          Active projects · Last 14 days
        </button>
      )}
      {(selected === 'all' || selected === 'group') && (
        <div class="progress-detail">
          {selected === 'group' && <button type="button" class="close-progress" onClick={()=>select('')}>Close</button>}
          <p>Each hill rises as you check off tasks in that project. The sun follows today’s completions across the vault.</p>
          <div class="project-choices">
            {hills.filter(h=>selected==='all' || linked.includes(h.project.path)).map(({ project, tasks }) => (
              <button type="button" key={project.path} onClick={() => select(project.path)}>
                {titleOf(project)}{tasks.length > 0 && <span> · {tasks.length} done</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {(hill || daily) && (
        <div class="progress-detail" aria-live="polite">
          <button type="button" class="close-progress" onClick={() => select('')}>Close</button>
          {hill && <a href={fileHref(hill.project)}>{titleOf(hill.project)} ↗</a>}
          {hill && tasks.length > 0 && <span> · {plural(tasks.length, 'task', 'tasks')} completed</span>}
          {hill && !tasks.length && <p>Ready whenever you are.</p>}
          <ul>{tasks.map((t) => (
            <li key={t.path}><a href={taskHref(t)}>{titleOf(t)}</a><small>{dayMonth(String(t.fm.done))}</small></li>
          ))}</ul>
        </div>
      )}
    </section>
  );
}
