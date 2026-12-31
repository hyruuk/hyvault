import { readKnowledge } from '../lib/knowledge';
import { useEffect, useState } from 'preact/hooks';
import { stickyFeed, stickyLines } from '../../shared/sticky';
import { isHiddenScheduled, isTask, slugOf, statusOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { views, explanations, type View, parseWidgetSettings, selectWidgetTitles, widgetCandidates, type WidgetSettings } from '../../shared/widget';
import { api, ApiError, type WidgetResponse } from '../api';
import { Drawing } from '../components/Drawing';
import { scene } from '../../shared/scene';
import { clock, useStore, toast } from '../store';
import './widget.css';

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
  const titles = selectWidgetTitles(items, draft, clock().date);
  const tasks = widgetCandidates(items, clock().date);
  const lines = stickyLines(items, draft, clock().date);
  // Tasks of the note, and those hidden earlier, so that hiding can be undone.
  const inNote = new Set(lines.map(line => line.item));
  const offered = !draft.sticky ? [] : items.filter(it => isTask(it) && it.path.startsWith('tasks/') && !tasks.includes(it) &&
    (inNote.has(it) || (draft.hidden.includes(slugOf(it.path)) && !['done','dropped'].includes(statusOf(it)) && !isHiddenScheduled(it, clock().date))));
  const empty = !titles.length && !lines.length;
  const available = (Object.keys(views) as View[]).filter(v=>v!=='tasks');
  const selected = draft.rotation?.views.filter(id=>id!=='tasks') ?? [];
  const rotation = draft.rotation ? {minutes:draft.rotation.minutes,views:selected.length>=2 ? selected : available} : undefined;
  const current = draft.view && draft.view!=='tasks' ? draft.view : selected[0] ?? 'zen';
  const drawing = scene(items,{...draft,view:current},clock().date,knowledge.graph?.edges,knowledge.refused,knowledge.themes ?? []);
  const header = drawing?.label ?? (!empty ? 'TODAY' : 'TODAY   ·   Nothing picked');
  const show = draft.showHeader || (drawing ? !drawing.shapes.length : empty);
  const toggle = (id: Exclude<View,'tasks'>) => {
    if (!rotation) return;
    const next = rotation.views.includes(id) ? rotation.views.filter(v=>v!==id) : [...rotation.views,id];
    update({rotation:{...rotation, views:next}, view:next.includes(id) ? id : next[0]});
  };
  return (
    <div class="widget-settings">
      <header class="page-header">
        <h1>Widget</h1>
        <a class="btn btn-sm" href="/hyvault.apk" download>Install or update APK</a>
      </header>
      <div class="widget-stage">
        <div class={`widget-preview ${draft.theme} ${draft.layout}`} aria-label="Widget preview" role="group">
          <div class="widget-heading">
            <span class="widget-logo" aria-hidden="true"/>
            <span>{show && header}</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
              <path d="M20 11a8 8 0 1 0-2 7M20 5v6h-6"/>
            </svg>
          </div>
          {drawing && <Drawing drawing={drawing} theme={draft.theme} view={current}/>}
          {titles.map((title,i)=><p key={i}>{title}</p>)}
          {stickyFeed(lines).map(group=><div class="widget-note" key={group.label}>
            <strong>{group.label}</strong>
            <ul>{group.lines.map((line,i)=><li key={i}>{line}</li>)}</ul>
          </div>)}
        </div>
      </div>
      <fieldset disabled={saving}>
        <legend class="sr-only">Appearance</legend>
        <label class="widget-display">{rotation ? 'Preview in rotation' : 'Home screen'}
          <select value={current} onChange={e=>update({view:e.currentTarget.value as View})}>
            {(rotation?.views ?? available).map(id=><option key={id} value={id}>{views[id]}</option>)}
          </select>
        </label>
        <p class="widget-help">{explanations[current]}</p>
        <label class="switch"><input type="checkbox" checked={!!rotation}
          onChange={e=>update({rotation:e.currentTarget.checked ? {minutes:60,views:[current,...available.filter(v=>v!==current)]} : undefined})}/>
          Rotate home screen views
        </label>
        {rotation && <div class="widget-rotation">
          <label class="widget-display">Change every (minutes)
            <input type="number" min="1" max="1440" step="1" value={rotation.minutes || ''}
              onInput={e=>update({rotation:{...rotation,minutes:Number(e.currentTarget.value)}})}/>
          </label>
          {(!Number.isInteger(rotation.minutes) || rotation.minutes<1 || rotation.minutes>1440) &&
            <p role="alert">Enter a whole number from 1 to 1440 minutes.</p>}
          <div class="rotation-list">
            {available.map(id=><label key={id} class="switch">
              <input type="checkbox" checked={rotation.views.includes(id)} disabled={rotation.views.includes(id) && rotation.views.length===2}
                onChange={()=>toggle(id)}/>{views[id]}
            </label>)}
          </div>
          <p class="widget-help">Choose at least two. Android v7 rotates locally. Battery saving can delay changes. The preview lets you inspect any selected view.</p>
        </div>}
        <p class="widget-help"><a href="/gallery.png" target="_blank" rel="noopener">Preview all seven illustrations ↗</a> · In v7, use ‹ › or tap the sun and swipe left or right. Tap a point for a hint or double-tap to open the dashboard. Scroll the task list separately.</p>
        <div class="widget-controls">
          <label>Theme
            <select value={draft.theme} onChange={e => update({ theme: e.currentTarget.value as WidgetSettings['theme'] })}>
              <option value="midnight">Midnight</option><option value="paper">Paper</option><option value="forest">Forest</option>
            </select>
          </label>
          <label>Spacing
            <select value={draft.layout} onChange={e => update({ layout: e.currentTarget.value as WidgetSettings['layout'] })}>
              <option value="comfortable">Comfortable</option><option value="compact">Compact</option>
            </select>
          </label>
          <label>Tasks
            <select value={draft.limit} onChange={e => update({ limit: Number(e.currentTarget.value) as WidgetSettings['limit'] })}>
              {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <label class="switch"><input type="checkbox" checked={draft.showHeader} onChange={e => update({ showHeader: e.currentTarget.checked })} /> Show heading</label>
        <label class="switch"><input type="checkbox" checked={draft.showLabels !== false}
          onChange={e=>update({showLabels:e.currentTarget.checked})}/> Show names in tap hints</label>
        <p class="widget-help">Send eligible note, project and theme names to the home screen. Turn this off to use numbered hints. Private and no-widget notes are excluded.</p>
        <h2>Sticky note</h2>
        <label class="switch"><input type="checkbox" checked={!!draft.sticky}
          onChange={e=>update({sticky:e.currentTarget.checked || undefined})}/> Show reminders under today’s tasks</label>
        <p class="widget-help">A few things worth remembering, seven lines at most. Your assistant’s note comes first, then what is due within a week, what matters, and tasks you could do, which change every day. Private and no-widget items are excluded, as are tasks of private projects.</p>
        {draft.sticky && <p class="widget-help">App versions 5 to 9 show these lines in three plain rows, and also on the lock screen if you allowed titles there. Version 10 groups them, opens a line on a double tap and keeps them off the lock screen. Version 11 adds a box to tick each task, and one tap opens it.</p>}
        {offered.length>0 && <ul>
          {offered.map(task => <li key={task.path}>
            <label>
              <span>{titleOf(task)}</span>
              <select value={draft.hidden.includes(slugOf(task.path)) ? 'hide' : 'auto'} onChange={e => choose(slugOf(task.path), e.currentTarget.value)}>
                <option value="auto">Auto</option><option value="hide">Hidden</option>
              </select>
            </label>
          </li>)}
        </ul>}
        <h2>Tasks for today</h2>
        {drawing && <p class="widget-help">If enabled on your phone, the lock screen keeps showing Today tasks. The same tasks appear below every illustration.</p>}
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
