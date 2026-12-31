import './assistant.css';
import { useState } from 'preact/hooks';
import { titleOf } from '../../shared/tasks';
import { Changes } from '../components/Changes';
import { EmailAlerts } from '../components/EmailAlerts';
import { Question } from '../components/Question';
import { ThreadView } from '../components/ThreadView';
import { Disclosure, Empty, PageHeader, Section } from '../components/ui';
import { WatchRow } from '../components/WatchRow';
import { byType, linkResolver, openForOwner, threads, watchState } from '../lib/data';
import { AGENT_NAME } from '../roles';
import { clock, useStore } from '../store';

const QUESTIONS_FIRST = 5;

export function Assistant() {
  const items = useStore().snap!.items;
  const today = clock().date;
  const [all, setAll] = useState(false);
  const questions = openForOwner(items);
  const watches = byType(items, 'watch')
    .map((w) => ({ w, state: watchState(w, today) }))
    .sort((a, b) => (b.state.last?.date ?? '').localeCompare(a.state.last?.date ?? '') || titleOf(a.w).localeCompare(titleOf(b.w), 'en'));
  const current = watches.filter(({ w }) => w.fm.status !== 'done');
  const finished = watches.filter(({ w }) => w.fm.status === 'done');
  // automatic signals are not conversations
  const talks = threads(items).filter((t) => !t.messages.every((m) => m.fm.signal));
  const resolve = linkResolver(items);

  return (
    <>
      <PageHeader title={AGENT_NAME} lead="What needs your answer, what changed, and what the watches found." />

      <Section title="To decide" id="decide">
        {questions.length === 0 ? (
          <Empty>Nothing is waiting for you.</Empty>
        ) : (
          <ul class="messages">
            {(all ? questions : questions.slice(0, QUESTIONS_FIRST)).map((m) => (
              <Question key={m.path} m={m} today={today} />
            ))}
          </ul>
        )}
        {questions.length > QUESTIONS_FIRST && !all && (
          <button type="button" class="link-btn" onClick={() => setAll(true)}>Show the others</button>
        )}
      </Section>

      <Section title="What changed" id="changes">
        <Changes />
      </Section>

      <Section title="Watches" id="watches">
        {watches.length === 0 && <Empty>No watches yet.</Empty>}
        <ul class="watch-list">
          {current.map(({ w, state }) => <WatchRow key={w.path} w={w} state={state} today={today} />)}
        </ul>
        {finished.length > 0 && (
          <Disclosure label="Completed">
            <ul class="watch-list">
              {finished.map(({ w, state }) => <WatchRow key={w.path} w={w} state={state} today={today} />)}
            </ul>
          </Disclosure>
        )}
      </Section>

      <div class="assistant-more">
        {talks.length > 0 && (
          <Disclosure label="Past conversations">
            <ul class="threads">
              {talks.map((t) => <ThreadView key={t.root} t={t} today={today} resolve={resolve} />)}
            </ul>
          </Disclosure>
        )}
        <EmailAlerts />
      </div>
    </>
  );
}
