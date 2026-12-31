import { AGENT_ID, AGENT_NAME } from '../roles';
import type { Resolver } from '../lib/markdown';
import { useEffect, useReducer, useState } from 'preact/hooks';
import { isBlocked } from '../../shared/chains';
import { doneToday, proposedTasks, slugOf, todayTasks, upcoming, type AgendaEntry } from '../../shared/tasks';
import type { Item } from '../../shared/types';
import { Gallery } from '../components/Gallery';
import { Question } from '../components/Question';
import { StickyLink } from '../components/StickyLink';
import { TaskRow } from '../components/TaskRow';
import { AutoTextarea, Empty, Markdown, Section } from '../components/ui';
import { sendMessage } from '../lib/actions';
import { latestBrief, linkResolver, openForOwner, projectsBySlug, projectTitle } from '../lib/data';
import { cap, clockTime, dayMonth, longDate, relDay } from '../lib/format';
import { clock, useStore } from '../store';

const SHOWN_FIRST = 3;

/** Re-render every minute so the date follows the clock. */
function useMinute() {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const id = setInterval(() => tick(undefined), 60_000);
    return () => clearInterval(id);
  }, []);
}

export function Today() {
  useMinute();
  const s = useStore();
  const items = s.snap!.items;
  const today = clock().date;
  const projects = projectsBySlug(items);
  const brief = latestBrief(items, 'morning');
  const briefSlugs = brief && brief.fm.date === today && Array.isArray(brief.fm.proposed) ? (brief.fm.proposed as string[]) : [];
  const mine = todayTasks(items, today);
  const done = doneToday(items, today);
  const proposed = proposedTasks(items, today, briefSlugs).filter((t) => !isBlocked(items, t));
  const messages = openForOwner(items);
  const agenda = upcoming(items, today, 7);
  const resolve = linkResolver(items);
  const [showAll, setShowAll] = useState(false);
  const [light, setLight] = useLightDay(today);
  const visible = showAll ? mine : mine.slice(0, SHOWN_FIRST);
  const pt = (t: Item) => projectTitle(projects, t.fm.project);
  // a light day: one thing, the first of today's tasks, else the first proposal
  const one = mine[0] ?? proposed[0];

  return (
    <>
      <header class="page-header today-header">
        <h1>{cap(longDate(today))}</h1>
        <label class="switch light-switch">
          <input type="checkbox" checked={light} onChange={(e) => setLight((e.target as HTMLInputElement).checked)} />
          <span>Light day</span>
        </label>
      </header>
      <StickyLink items={items} today={today} />
      <Gallery key={today} items={items} today={today} done={done} />

      {light ? (
        <section class="section light-day" aria-label="Light day">
          <p class="light-line">One thing today.</p>
          {one ? (
            <ul class="tasks">
              <TaskRow task={one} variant={mine[0] ? 'today' : 'proposed'} today={today} projectTitle={pt(one)} />
            </ul>
          ) : (
            <Empty>Nothing planned. Enjoy the day.</Empty>
          )}
        </section>
      ) : (
        <>
          {proposed.length > 0 && (
            <Section title="Suggestions" id="proposed" aside={<span class="section-note">from {AGENT_NAME}</span>}>
              <ul class="tasks">
                {proposed.map((t) => (
                  <TaskRow key={t.path} task={t} variant="proposed" today={today} projectTitle={pt(t)} />
                ))}
              </ul>
            </Section>
          )}

          <Section title="Today" id="today">
            {mine.length === 0 ? (
              <Empty>{done.length ? 'All done for today.' : proposed.length ? 'Nothing picked yet.' : 'Nothing planned. Enjoy the day.'}</Empty>
            ) : (
              <ul class="tasks">
                {visible.map((t) => (
                  <TaskRow key={t.path} task={t} variant="today" today={today} projectTitle={pt(t)} />
                ))}
              </ul>
            )}
            {mine.length > SHOWN_FIRST && (
              <button type="button" class="link-btn" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show first three' : `Show ${mine.length - SHOWN_FIRST} more`}
              </button>
            )}
          </Section>
        </>
      )}

      {brief && <Brief brief={brief} today={today} resolve={resolve} />}

      <Section title="Coming up" id="upcoming">
        {agenda.length === 0 ? <Empty>Nothing scheduled this week.</Empty> : <Agenda entries={agenda} today={today} />}
      </Section>

      {messages.length > 0 && (
        <Section title={messages.every((m) => m.fm.from === AGENT_ID) ? `Messages from ${AGENT_NAME}` : 'Messages'} id="messages">
          <ul class="messages">
            {messages.slice(0, 2).map((m) => (
              <Question key={m.path} m={m} today={today} />
            ))}
          </ul>
          {messages.length > 2 && <a class="messages-more" href="#/assistant">See the others</a>}
        </Section>
      )}

      <WriteToAssistant />
    </>
  );
}

/** “Journée légère” for a given day, kept in this browser only (nothing is written). */
function useLightDay(today: string): [boolean, (on: boolean) => void] {
  const key = `light-day:${today}`;
  const [on, setOn] = useState(() => localStorage.getItem(key) === '1');
  useEffect(() => setOn(localStorage.getItem(key) === '1'), [key]);
  return [
    on,
    (v) => {
      if (v) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
      setOn(v);
    },
  ];
}

/** The morning brief, folded to its first lines; “Lire le brief” opens it. */
function Brief({ brief, today, resolve }: { brief: Item; today: string; resolve: Resolver }) {
  const date = String(brief.fm.date ?? '');
  const isToday = date === today;
  const [open, setOpen] = useState(false);
  const bodyId = `brief-${slugOf(brief.path)}`;
  return (
    <section class={`brief${open ? ' is-open' : ''}`} aria-labelledby="brief-title">
      <div class="brief-head">
        <h2 id="brief-title" class="brief-title">
          Morning brief{!isToday && date && <span class="muted"> · {dayMonth(date)}</span>}
        </h2>
      </div>
      <div id={bodyId} class="brief-fold">
        <Markdown text={brief.body} resolve={resolve} class="brief-body" />
      </div>
      <button type="button" class="link-btn brief-more" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        {open ? 'Show less' : 'Read brief'}
      </button>
    </section>
  );
}

const KIND_LABEL: Record<AgendaEntry['kind'], string> = { due: 'due', follow_up: 'follow up', watch: 'watch' };

function Agenda({ entries, today }: { entries: AgendaEntry[]; today: string }) {
  const days = [...new Set(entries.map((e) => e.date))];
  return (
    <dl class="agenda">
      {days.map((d) => (
        <div class="agenda-day" key={d}>
          <dt>{cap(relDay(d, today))}</dt>
          {entries
            .filter((e) => e.date === d)
            .map((e) => (
              <dd key={e.path + e.kind}>
                <span class="agenda-title">{e.title}</span>
                <span class="agenda-kind">
                  {KIND_LABEL[e.kind]}
                  {e.time ? ` · ${clockTime(e.time)}` : ''}
                </span>
              </dd>
            ))}
        </div>
      ))}
    </dl>
  );
}

function WriteToAssistant() {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  return (
    <section class="section write-agent" aria-labelledby="write-agent-title">
      <div class="section-head">
        <h2 id="write-agent-title">Write to {AGENT_NAME}</h2>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          const t = text;
          setText('');
          setSent(true);
          setTimeout(() => setSent(false), 3000);
          await sendMessage(t, { to: AGENT_ID });
        }}
      >
        <AutoTextarea label={`Message for ${AGENT_NAME}`} value={text} onInput={setText} placeholder="A thought, a question, an idea…" />
        <div class="form-actions">
          <button class="btn btn-accent btn-sm" disabled={!text.trim()}>
            Send
          </button>
          <span class="muted small" aria-live="polite">
            {sent ? `Sent. ${AGENT_NAME} will read it on the next check.` : 'Ctrl + Enter to send'}
          </span>
        </div>
      </form>
    </section>
  );
}
