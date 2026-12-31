import { useEffect, useRef, useState } from 'preact/hooks';
import { canUndoPath, type ChangedFile, type ChangeSummary, untouchedSince } from '../../shared/changes';
import { nowIn } from '../../shared/dates';
import { guessType } from '../../shared/paths';
import { api } from '../api';
import { AGENT_ID, AGENT_NAME } from '../roles';
import { fileHref, fileTitle } from '../lib/data';
import { cap, clockTime, relDay } from '../lib/format';
import { markSeen, seenBefore } from '../lib/seen';
import { stemOf } from '../lib/links';
import { clock, configValue, undoChange, useStore } from '../store';
import { Empty, Icon } from './ui';

const SHOWN = 8;

// commits never change: what was read once is kept while the page is open
const filesOf = new Map<string, ChangedFile[]>();
const undone = new Set<string>();

export function Changes() {
  const sha = useStore().snap!.sha;
  const [changes, setChanges] = useState<ChangeSummary[]>([]);
  const [next, setNext] = useState<number | null>(1);
  const [shown, setShown] = useState(SHOWN);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const wanted = useRef(0);

  // enough pages to fill the list: the history also holds the owner's commits
  const read = async (from: ChangeSummary[], page: number | null, goal: number) => {
    const turn = ++wanted.current;
    setState('loading');
    try {
      let all = from;
      let at = page;
      for (let i = 0; i < 5 && at !== null && all.length < goal; i++) {
        const res = await api.changes(AGENT_ID, at);
        const known = new Set(all.map((c) => c.commit));
        all = [...all, ...res.changes.filter((c) => !known.has(c.commit))];
        at = res.next;
      }
      if (turn !== wanted.current) return;
      setChanges(all);
      setNext(at);
      setState('ready');
      if (all[0]) markSeen(all[0].at);
    } catch {
      if (turn === wanted.current) setState('error');
    }
  };
  // again when the vault moved, e.g. after an answer the assistant acted on
  useEffect(() => void read([], 1, Math.max(shown, SHOWN)), [sha]);

  const tz = configValue('timezone', 'UTC');
  const today = clock().date;
  const since = seenBefore();
  const days = new Map<string, ChangeSummary[]>();
  for (const c of changes.slice(0, shown)) {
    const { date } = nowIn(tz, new Date(c.at));
    days.set(date, [...(days.get(date) ?? []), c]);
  }
  const more = changes.length > shown || next !== null;

  return (
    <>
      {state === 'error' && (
        <p class="notice-soft notice">
          Could not read the history.{' '}
          <button type="button" class="link-btn" onClick={() => read(changes, next, shown)}>Retry</button>
        </p>
      )}
      {!changes.length && state === 'loading' && <p class="muted" aria-busy="true">Reading the history…</p>}
      {!changes.length && state === 'ready' && <Empty>{AGENT_NAME} has not changed anything yet.</Empty>}
      {[...days].map(([date, list]) => (
        <section key={date} class="change-day" aria-label={cap(relDay(date, today))}>
          <h3 class="change-date">{cap(relDay(date, today))}</h3>
          <ul class="changes">
            {list.map((c) => (
              <ChangeRow key={c.commit} c={c} time={clockTime(nowIn(tz, new Date(c.at)).time)} fresh={!!since && Date.parse(c.at) > Date.parse(since)} />
            ))}
          </ul>
        </section>
      ))}
      {changes.length > 0 && more && (
        <button
          type="button"
          class="link-btn"
          disabled={state === 'loading'}
          onClick={() => {
            const goal = shown + 20;
            setShown(goal);
            if (changes.length < goal && next !== null) void read(changes, next, goal);
          }}
        >
          Show earlier
        </button>
      )}
    </>
  );
}

function ChangeRow({ c, time, fresh }: { c: ChangeSummary; time: string; fresh: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <li class={`change${open ? ' is-open' : ''}`}>
      <button type="button" class="change-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" size={16} />
        <span class="change-text">
          {c.text}
          {fresh && <span class="pill">new</span>}
        </span>
        <span class="muted small">{time}</span>
      </button>
      {open && <ChangeDetail c={c} />}
    </li>
  );
}

const KIND = { added: 'Added', edited: 'Edited', removed: 'Removed' };

function ChangeDetail({ c }: { c: ChangeSummary }) {
  const items = useStore().snap!.items;
  const [files, setFiles] = useState(filesOf.get(c.commit));
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const read = async () => {
    setFailed(false);
    try {
      const res = await api.changedFiles(c.commit);
      filesOf.set(c.commit, res.files);
      setFiles(res.files);
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => void (files ?? read()), []);

  if (failed)
    return (
      <p class="change-detail muted">
        Could not read this change. <button type="button" class="link-btn" onClick={read}>Retry</button>
      </p>
    );
  if (!files) return <p class="change-detail muted" aria-busy="true">Reading…</p>;
  if (!files.length) return <p class="change-detail muted">Nothing in your notes, tasks or projects.</p>;

  const now = new Map(items.map((i) => [i.path, i]));
  const undoable = files.filter((f) => canUndoPath(f.path));
  const ready = undoable.filter((f) => untouchedSince(f, now.get(f.path)?.sha));
  // a rename undone by half would leave the note twice, or nowhere
  const whole = ready.length === undoable.length;
  return (
    <div class="change-detail">
      <ul class="change-files">
        {files.map((f) => {
          const item = now.get(f.path);
          return (
            <li key={f.path}>
              <p>
                <span class="muted">{KIND[f.kind]} {guessType(f.path) === 'handoff' ? 'message' : guessType(f.path)} · </span>
                {item ? <a href={fileHref(item)}>{fileTitle(item)}</a> : <span>{stemOf(f.path)}</span>}
                {!undone.has(c.commit) && canUndoPath(f.path) && !untouchedSince(f, item?.sha) && <span class="muted"> · changed since</span>}
              </p>
              {f.kind === 'edited' && f.diff && <Diff text={f.diff} />}
            </li>
          );
        })}
      </ul>
      {undone.has(c.commit) && <p class="muted" role="status">Undone. {AGENT_NAME} will leave it as you put it.</p>}
      {!undone.has(c.commit) && undoable.length > 0 && !whole && <p class="muted small">Something here changed since, so it can no longer be undone in one go. Open the file to edit it.</p>}
      {!undone.has(c.commit) && whole && undoable.length > 0 && (asking ? (
        <div class="change-undo" role="group" aria-label="Confirm">
          <span>Put {undoable.length === 1 ? 'it' : `these ${undoable.length} files`} back as before?</span>
          <button
            type="button"
            class="btn btn-sm btn-accent"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              if (await undoChange(c.commit, undoable.map((f) => f.path), c.text)) undone.add(c.commit);
              setBusy(false);
              setAsking(false);
            }}
          >
            {busy ? 'Undoing…' : 'Undo'}
          </button>
          <button type="button" class="btn btn-sm btn-quiet" disabled={busy} onClick={() => setAsking(false)}>Keep</button>
        </div>
      ) : (
        <button type="button" class="btn btn-sm btn-quiet change-undo-ask" onClick={() => setAsking(true)}>Undo this change</button>
      ))}
    </div>
  );
}

const DIFF_LINES = 14;

/** Added and removed lines only, without the bookkeeping fields. */
function Diff({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const lines = text.split('\n').filter((l) => /^[+-]/.test(l) && l.slice(1).trim() && !/^[+-](updated|proposed|last_run|next_run|next_reminder): /.test(l));
  if (!lines.length) return null;
  return (
    <div class="diff">
      {(all ? lines : lines.slice(0, DIFF_LINES)).map((l, i) => (
        <p key={i} class={l[0] === '+' ? 'diff-add' : 'diff-del'}>
          <span aria-hidden="true">{l[0] === '+' ? '+' : '−'}</span>
          <span class="sr-only">{l[0] === '+' ? 'Added: ' : 'Removed: '}</span>
          <span>{l.slice(1)}</span>
        </p>
      ))}
      {lines.length > DIFF_LINES && !all && <button type="button" class="link-btn" onClick={() => setAll(true)}>Show all</button>}
    </div>
  );
}
