import { AGENT_NAME } from '../roles';
import { useMemo, useState } from 'preact/hooks';
import { journalPath, proposeTitle } from '../../shared/paths';
import { needsReview, slugOf, statusOf, titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { Empty, PageHeader } from '../components/ui';
import { deleteCapture, fileAsJournal, fileAsNote, fileAsTask, mergeCapture } from '../lib/actions';
import { byType, noteIndex, projectOptions, taskHref } from '../lib/data';
import { dayMonth, when } from '../lib/format';
import { noteHref, noteTitleOf } from '../lib/links';
import { similarItems, type Match } from '../lib/rank';
import { clock, toast, useStore } from '../store';

const HINTS: Record<string, string> = { task: 'a task', note: 'a note', journal: 'a journal entry', project: 'a project', cv: 'a CV update' };

export const NOTE_KINDS: Array<[string, string]> = [
  ['fleeting', 'Fleeting idea'],
  ['personal', 'Personal'],
  ['literature', 'Reading'],
  ['draft', 'Draft'],
  ['reference', 'Reference'],
  ['admin', 'Admin'],
  ['permanent', 'Permanent'],
];

export function Inbox() {
  const s = useStore();
  const items = s.snap!.items;
  const today = clock().date;
  const captures = byType(items, 'capture').sort((a, b) => String(a.fm.created ?? a.path).localeCompare(String(b.fm.created ?? b.path)));
  const projects = byType(items, 'project').filter((p) => p.fm.status === 'active' || p.fm.status === 'permanent' || p.fm.status === 'side' || p.fm.status === 'paused');
  const journal = items.find((i) => i.path === journalPath(today));

  return (
    <>
      <PageHeader title="Inbox" lead={`Captures from you and ${AGENT_NAME}, oldest first.`} />
      {captures.length === 0 ? (
        <Empty>Inbox clear.</Empty>
      ) : (
        <ul class="cards">
          {captures.map((c) => (
            <Capture key={c.path} c={c} today={today} projects={projects} journal={journal} />
          ))}
        </ul>
      )}
    </>
  );
}

type Mode = null | 'task' | 'note' | 'journal' | 'delete';

const PRIMARY: Record<string, Mode> = { task: 'task', note: 'note', journal: 'journal' };
const isLive = (t: Item) => !needsReview(t) && !['done', 'dropped'].includes(statusOf(t));

function Capture({ c, today, projects, journal }: { c: Item; today: string; projects: Item[]; journal?: Item }) {
  const items = useStore().snap!.items;
  const [mode, setMode] = useState<Mode>(null);
  const proposed = proposeTitle(c.body);
  const [title, setTitle] = useState(proposed);
  const [project, setProject] = useState('');
  const [kind, setKind] = useState(c.fm.hint === 'journal' ? 'personal' : 'fleeting');
  const hint = typeof c.fm.hint === 'string' ? HINTS[c.fm.hint] : undefined;
  const primary = typeof c.fm.hint === 'string' ? PRIMARY[c.fm.hint] : undefined;
  const busy = c.sha === '';
  const open = (m: Mode) => {
    setTitle(proposed);
    setMode(mode === m ? null : m);
  };
  const like = useMemo(() => {
    if (mode === 'task') return similarItems(c.body, byType(items, 'task').filter(isLive), titleOf);
    if (mode === 'note') return similarItems(c.body, noteIndex(items).notes, noteTitleOf);
    return [];
  }, [mode, items, c.body]);

  const filed = (path: string | null, label: string) => {
    if (!path) return;
    const href = path.startsWith('tasks/') ? taskHref(slugOf(path)) : path.startsWith('journal/') ? undefined : noteHref(path);
    toast(label, 6000, href ? { href, label: 'open' } : undefined);
  };
  const btn = (m: Exclude<Mode, null | 'delete'>, label: string) => (
    <button type="button" class={`btn btn-sm${primary === m ? ' btn-primary-soft' : ''}`} aria-expanded={mode === m} onClick={() => open(m)} disabled={busy}>
      {label}
    </button>
  );
  const order: Array<[Exclude<Mode, null | 'delete'>, string]> = [
    ['task', '→ Task'],
    ['note', '→ Note'],
    ['journal', '→ Journal'],
  ];
  if (primary && primary !== 'delete') order.sort((a, b) => Number(b[0] === primary) - Number(a[0] === primary));

  return (
    <li class="card capture">
      <p class="capture-text">{c.body.trim() || <span class="muted">(empty)</span>}</p>
      <p class="capture-meta">
        {when(String(c.fm.created ?? ''), today)}
        {hint && <> · {c.fm.source === 'app' ? 'You suggested' : `${AGENT_NAME} suggested`} {hint}</>}
        {c.fm.source === 'app' && !hint && <> · captured in the app</>}
      </p>
      <div class="capture-actions" role="group" aria-label="File this capture">
        {order.map(([m, label]) => btn(m, label))}
        <button type="button" class="btn btn-quiet btn-sm" aria-expanded={mode === 'delete'} onClick={() => open('delete')} disabled={busy}>
          Delete
        </button>
      </div>

      {mode === 'task' && (
        <form
          class="file-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (title.trim()) filed(await fileAsTask(c, title, project || undefined), 'Saved to tasks.');
          }}
        >
          <label class="field">
            <span>Task title</span>
            <input class="input" value={title} required onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          </label>
          <label class="field">
            <span>Project</span>
            <select class="input" value={project} onChange={(e) => setProject((e.target as HTMLSelectElement).value)}>
              <option value="">No project</option>
              {projectOptions(projects).map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <div class="form-actions">
            <button class="btn btn-accent btn-sm">Create task</button>
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
          <Alike capture={c} like={like} kind="task" />
        </form>
      )}

      {mode === 'note' && (
        <form
          class="file-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (title.trim()) filed(await fileAsNote(c, title, kind), 'Saved to notes.');
          }}
        >
          <label class="field">
            <span>Note title</span>
            <input class="input" value={title} required onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          </label>
          <label class="field">
            <span>Type</span>
            <select class="input" value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}>
              {NOTE_KINDS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div class="form-actions">
            <button class="btn btn-accent btn-sm">Create note</button>
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
          <Alike capture={c} like={like} kind="note" />
        </form>
      )}

      {mode === 'journal' && (
        <div class="file-form">
          <p>Add this text to the journal for {dayMonth(today)}{journal ? '' : ' (a new entry will be created)'} ?</p>
          <div class="form-actions">
            <button
              type="button"
              class="btn btn-accent btn-sm"
              onClick={async () => {
                const ok = await fileAsJournal(c, journal);
                if (ok) toast('Added to today’s journal.');
              }}
            >
              Add to journal
            </button>
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === 'delete' && (
        <div class="file-form">
          <p>Delete this capture? A copy stays in Git history.</p>
          <div class="form-actions">
            <button type="button" class="btn btn-sm" onClick={() => deleteCapture(c)}>
              Delete
            </button>
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => setMode(null)}>
              Keep
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** “Ressemble à …”: up to three existing items; “Fusionner” adds the capture's text to one of them. */
function Alike({ capture, like, kind }: { capture: Item; like: Array<{ item: Item; match: Match }>; kind: 'task' | 'note' }) {
  if (!like.length) return null;
  return (
    <div class="alike">
      <p class="alike-head">Similar to {like.length === 1 ? `an existing ${kind}` : `existing ${kind}s`}:</p>
      <ul class="alike-list">
        {like.map(({ item, match }) => {
          const label = item.type === 'note' ? noteTitleOf(item) : titleOf(item);
          const why = [...match.tags.map((t) => `#${t}`), ...match.words].slice(0, 3).join(', ');
          return (
            <li key={item.path} class="alike-item">
              <a href={item.type === 'note' ? noteHref(item.path) : taskHref(item)} class="alike-title">
                {label}
              </a>
              {why && <span class="alike-why">shared {why}</span>}
              <button
                type="button"
                class="btn btn-quiet btn-sm alike-merge"
                onClick={async () => {
                  const ok = await mergeCapture(capture, item);
                  if (ok) toast(`Added to “${label}”.`, 6000, { href: item.type === 'note' ? noteHref(item.path) : taskHref(item), label: 'open' });
                }}
              >
                Merge
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
