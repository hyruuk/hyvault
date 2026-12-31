import type { Item } from '../../shared/types';
import { titleOf } from '../../shared/tasks';
import { AGENT_ID } from '../roles';
import { setWatchStatus } from '../lib/actions';
import { fileHref, plainDescription, type WatchState, who, watchDescription } from '../lib/data';
import { clockTime, relDay, when } from '../lib/format';
import { recurrenceLabel } from './TaskRow';
import { Disclosure } from './ui';

/** "weekly:mon 08:00" → "every Monday at 8:00"; free text stays as written. */
function scheduleLabel(s: string): string {
  const m = s.trim().match(/^(\S+)(?:\s+(\d{1,2}:\d{2}))?$/);
  if (!m || !/^(daily|weekdays|weekly:|monthly:|yearly:|every:)/.test(m[1])) return s;
  const rule = recurrenceLabel(m[1]);
  return m[2] ? `${rule} at ${clockTime(m[2].padStart(5, '0'))}` : rule;
}

/** What a watch found last. Its settings and earlier results are one tap away. */
export function WatchRow({ w, state, today }: { w: Item; state: WatchState; today: string }) {
  const status = String(w.fm.status ?? 'active');
  const paused = status === 'paused';
  const { last, earlier, quiet } = state;
  const desc = plainDescription(watchDescription(w.body));
  const ran = w.fm.last_run ? when(String(w.fm.last_run), today) : '';
  return (
    <li class={`watch status-${status}`}>
      <h3 class="watch-title">
        <a class="task-link" href={fileHref(w)}>{titleOf(w)}</a>
        {status !== 'active' && <span class="pill">{paused ? 'paused' : 'completed'}</span>}
      </h3>
      {last && (
        <p class="watch-result">
          {last.date && <span class="muted">{relDay(last.date, today)} · </span>}
          {last.text}
        </p>
      )}
      {!last && !quiet && status === 'active' && <p class="watch-result muted">{ran ? `Ran ${ran}, no result written.` : 'First run to come.'}</p>}
      {quiet && <p class="watch-result muted">{ran ? `No result written since ${ran}.` : 'No result written yet.'}</p>}
      <Disclosure label="Details">
        {desc && <p class="watch-desc">{desc}</p>}
        <p class="watch-runs">
          {[scheduleLabel(String(w.fm.schedule ?? '')), w.fm.owner !== undefined && w.fm.owner !== AGENT_ID ? `by ${who(w.fm.owner)}` : ''].filter(Boolean).join(' · ')}
        </p>
        {earlier.length > 0 && (
          <ul class="watch-earlier" aria-label="Earlier results">
            {earlier.slice(0, 8).map((l, i) => (
              <li key={i}>{l.date && <span class="muted">{relDay(l.date, today)} · </span>}{l.text}</li>
            ))}
          </ul>
        )}
        {status !== 'done' && (
          <button type="button" class={`btn btn-sm${paused ? '' : ' btn-quiet'}`} onClick={() => setWatchStatus(w, paused ? 'active' : 'paused')} aria-label={`${paused ? 'Resume' : 'Pause'} “${titleOf(w)}”`}>
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
      </Disclosure>
    </li>
  );
}
