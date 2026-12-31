import { AGENT_ID, AGENT_NAME } from '../roles';
import { titleOf } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { recurrenceLabel } from '../components/TaskRow';
import { Disclosure, Empty, PageHeader } from '../components/ui';
import { setWatchStatus } from '../lib/actions';
import { fileHref, byType, lastLogLine, plainDescription, who, watchDescription } from '../lib/data';
import { clockTime, when } from '../lib/format';

/** "weekly:mon 08:00" → "chaque lundi à 8 h 00"; free text stays as written. */
function scheduleLabel(s: string): string {
  const m = s.trim().match(/^(\S+)(?:\s+(\d{1,2}:\d{2}))?$/);
  if (!m || !/^(daily|weekdays|weekly:|monthly:|yearly:|every:)/.test(m[1])) return s;
  const rule = recurrenceLabel(m[1]);
  return m[2] ? `${rule} at ${clockTime(m[2].padStart(5, '0'))}` : rule;
}
import { clock, useStore } from '../store';

const KINDS: Record<string, string> = { watch: 'Watch', reminder: 'Reminder', routine: 'Routine' };
const STATUS: Record<string, string> = { active: 'active', paused: 'paused', done: 'completed' };

export function Watches() {
  const s = useStore();
  const items = s.snap!.items;
  const today = clock().date;
  const watches = byType(items, 'watch').sort(
    (a, b) => String(a.fm.next_run ?? '9999').localeCompare(String(b.fm.next_run ?? '9999')) || titleOf(a).localeCompare(titleOf(b), 'en'),
  );
  const current = watches.filter((w) => w.fm.status !== 'done');
  const finished = watches.filter((w) => w.fm.status === 'done');

  return (
    <>
      <PageHeader title="Watches" lead={`What ${AGENT_NAME} monitors for you. Paused watches stay quiet.`} />
      {watches.length === 0 && <Empty>No watches yet.</Empty>}
      <ul class="watch-list">
        {current.map((w) => (
          <WatchCard key={w.path} w={w} today={today} />
        ))}
      </ul>
      {finished.length > 0 && (
        <Disclosure label="Completed">
          <ul class="watch-list">
            {finished.map((w) => (
              <WatchCard key={w.path} w={w} today={today} />
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  );
}

function WatchCard({ w, today }: { w: Item; today: string }) {
  const status = String(w.fm.status ?? 'active');
  const log = lastLogLine(w.body);
  const desc = plainDescription(watchDescription(w.body));
  const paused = status === 'paused';
  const runs = [
    w.fm.last_run ? `last run ${when(String(w.fm.last_run), today)}` : 'not run yet',
    !paused && w.fm.next_run ? `next ${when(String(w.fm.next_run), today)}` : '',
    w.fm.owner !== undefined && w.fm.owner !== AGENT_ID ? `by ${who(w.fm.owner)}` : '',
  ].filter(Boolean);
  return (
    <li class={`watch status-${status}`}>
      <div class="watch-head">
        <div>
          <p class="eyebrow">
            {[KINDS[String(w.fm.kind)] ?? String(w.fm.kind ?? ''), scheduleLabel(String(w.fm.schedule ?? ''))].filter(Boolean).join(' · ')}
          </p>
          <h2 class="watch-title">
            <a class="task-link" href={fileHref(w)}>{titleOf(w)}</a>
            {status !== 'active' && <span class="pill">{STATUS[status] ?? status}</span>}
          </h2>
        </div>
        {status !== 'done' && (
          <button type="button" class={`btn btn-sm${paused ? '' : ' btn-quiet'}`} onClick={() => setWatchStatus(w, paused ? 'active' : 'paused')} aria-label={`${paused ? 'Resume' : 'Pause'} “${titleOf(w)}”`}>
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
      </div>
      {desc && <p class="watch-desc">{desc}</p>}
      <p class="watch-runs">{runs.join(' · ')}</p>
      {log && <p class="watch-log">{log}</p>}
    </li>
  );
}
