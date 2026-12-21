import { readKnowledge } from '../lib/knowledge';
import { useEffect, useState } from 'preact/hooks';
import { slugOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { views, parseWidgetSettings, selectWidgetTitles, widgetCandidates, type WidgetSettings } from '../../shared/widget';
import { api, ApiError, type WidgetResponse } from '../api';
import { scene, palettes, type Scene } from '../../shared/scene';
import { clock, useStore, toast } from '../store';
import './widget.css';

function Drawing({drawing,theme}: {drawing: Scene; theme: WidgetSettings['theme']}) {
  return <svg viewBox="0 0 360 108" width="100%" role="img" aria-label={drawing.label}>
    {drawing.shapes.map(([index,x,y,...p],i)=>{
      const color = palettes[theme][index];
      if (p.length === 1) return <circle key={i} cx={x} cy={y} r={p[0]} fill={color}/>;
      if (p.length === 2) return <line key={i} x1={x} y1={y} x2={p[0]} y2={p[1]} stroke={color} stroke-width="2" stroke-linecap="round"/>;
      return <path key={i} d={`M${x} ${y} C${p.join(' ')} Z`} fill={color}/>;
    })}
  </svg>;
}

function describe(error: unknown) {
  if (error instanceof ApiError && error.status === 409) return 'Settings changed elsewhere. Reload before editing again.';
  return error instanceof Error ? error.message : 'Settings unavailable.';
}

function checked(data: WidgetResponse) {
  if (data.sha !== null && typeof data.sha !== 'string') throw new Error('Missing settings revision.');
  return { settings: parseWidgetSettings(data.settings), sha: data.sha };
}

export function Widget({ items, branch }: { items: Item[]; branch: string }) {
  const knowledge = readKnowledge(useStore().snap!.knowledge);
  const [saved, setSaved] = useState<WidgetResponse | null>(null);
  const [draft, setDraft] = useState<WidgetSettings | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setError('');
    setSaved(null);
    setDraft(null);
    api.widgetSettings().then(checked).then(data => {
      if (current) { setSaved(data); setDraft(data.settings); }
    }).catch(err => { if (current) setError(describe(err)); });
    return () => { current = false; };
  }, [attempt]);

  const reload = <button type="button" class="btn btn-sm" onClick={() => setAttempt(n => n + 1)}>Reload settings</button>;
  if (!draft || !saved) return <div class="notice" role="status">{error ? <>{error} {reload}</> : 'Loading widget…'}</div>;

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved.settings);
  const update = (patch: Partial<WidgetSettings>) => setDraft({ ...draft, ...patch });
  const choose = (slug: string, value: string) => {
    const pinned = draft.pinned.filter(s => s !== slug);
    const hidden = draft.hidden.filter(s => s !== slug);
    if (value === 'pin') pinned.unshift(slug);
    if (value === 'hide') hidden.push(slug);
    update({ pinned, hidden });
  };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const result = checked(await api.saveWidgetSettings({ settings: parseWidgetSettings(draft), sha: saved.sha }, branch));
      setSaved(result);
      setDraft(result.settings);
      toast('Widget settings saved.');
    } catch (err) {
      setError(describe(err));
    } finally { setSaving(false); }
  };
  const titles = selectWidgetTitles(items, draft);
  const tasks = widgetCandidates(items);
  const drawing = scene(items,draft,clock().date,knowledge.graph?.edges,knowledge.refused);
  return (
    <div class="widget-settings">
      <header class="page-header">
        <h1>Widget</h1>
        <a class="btn btn-sm" href="/hyvault.apk" download>Install or update APK</a>
      </header>
      <div class="widget-stage">
        <div class={`widget-preview ${draft.theme} ${draft.layout}`} aria-label="Widget preview" role="group">
          {drawing ? <>
            {(draft.showHeader || !drawing.shapes.length) && <strong>{drawing.label}</strong>}
            <Drawing drawing={drawing} theme={draft.theme}/>
          </> : <>
          {(draft.showHeader || !titles.length) && <strong>{titles.length ? 'TODAY' : 'TODAY   ·   Nothing picked'}</strong>}
          {titles.map((title, i) => <p key={i}>{title}</p>)}
          </>}
        </div>
      </div>
      <fieldset disabled={saving}>
        <legend class="sr-only">Appearance</legend>
        <label class="widget-display">Home screen
          <select value={draft.view ?? 'tasks'} onChange={e=>update({view:e.currentTarget.value as WidgetSettings['view']})}>
            {Object.entries(views).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {drawing && <p class="widget-help">Requires Android widget v3. {draft.view === 'zen'
          ? 'The sun rises with today’s completions. Hills show activity across active projects over 14 days.'
          : draft.view === 'week' ? 'Daily completions, oldest first. Today is highlighted. Recurring tasks count once on their latest completion.'
          : 'Up to 26 connected notes from the latest knowledge graph. Larger dots have more links. Tap to open Graph.'}</p>}
        <div class="widget-controls">
          <label>Theme
            <select value={draft.theme} onChange={e => update({ theme: e.currentTarget.value as WidgetSettings['theme'] })}>
              <option value="midnight">Midnight</option><option value="paper">Paper</option><option value="forest">Forest</option>
            </select>
          </label>
          <label hidden={!!drawing}>Spacing
            <select value={draft.layout} onChange={e => update({ layout: e.currentTarget.value as WidgetSettings['layout'] })}>
              <option value="comfortable">Comfortable</option><option value="compact">Compact</option>
            </select>
          </label>
          <label hidden={!!drawing}>Tasks
            <select value={draft.limit} onChange={e => update({ limit: Number(e.currentTarget.value) as WidgetSettings['limit'] })}>
              {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <label class="switch"><input type="checkbox" checked={draft.showHeader} onChange={e => update({ showHeader: e.currentTarget.checked })} /> Show heading</label>
        <h2>{drawing ? 'Lock screen tasks' : 'Tasks for today'}</h2>
        {drawing && <p class="widget-help">If enabled on your phone, the lock screen keeps showing Today tasks. Switch to Today to adjust the task count.</p>}
        <p class="widget-help">Most recently pinned first, then by priority. Hidden tasks stay hidden when picked again. Private tasks are excluded.</p>
        <ul>
          {tasks.map(task => {
            const slug = slugOf(task.path);
            return <li key={slug}>
              <label>
                <span>{titleOf(task)}</span>
                <select value={draft.hidden.includes(slug) ? 'hide' : draft.pinned.includes(slug) ? 'pin' : 'auto'}
                  onChange={e => choose(slug, e.currentTarget.value)}>
                  <option value="auto">Auto</option><option value="pin">Pinned</option><option value="hide">Hidden</option>
                </select>
              </label>
            </li>;
          })}
        </ul>
        {!tasks.length && <p class="widget-help">Pick a task in <a href="#/today">Today</a> to preview it here.</p>}
      </fieldset>
      {error && <div role="alert" class="notice">{error} {reload}</div>}
      <div class="widget-save">
        <span role="status">{dirty ? 'Unsaved changes' : 'Updates on the next phone sync'}</span>
        {dirty && <button class="btn btn-quiet btn-sm" disabled={saving} onClick={() => { setDraft(saved.settings); setError(''); }}>Undo</button>}
        <button class="btn btn-accent" disabled={saving || !dirty} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}
