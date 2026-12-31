import { EmailAlerts } from '../components/EmailAlerts';
import { OWNER_ID, AGENT_ID, AGENT_NAME, CODE_NAME } from '../roles';
import { useState } from 'preact/hooks';
import { RECIPIENTS, ThreadView } from '../components/ThreadView';
import { AutoTextarea, Disclosure, Empty, PageHeader } from '../components/ui';
import { sendMessage } from '../lib/actions';
import { linkResolver, threads, type Thread } from '../lib/data';
import { clock, useStore } from '../store';

export function Messages() {
  const s = useStore();
  const items = s.snap!.items;
  const today = clock().date;
  const every = threads(items);
  const resolve = linkResolver(items);
  // threads Owner is not part of (Coding agent ↔ Assistant) stay folded
  const all = every.filter(involvesOwner);
  const between = every.filter((t) => !involvesOwner(t));
  const open = all.filter((t) => t.open);
  const closed = all.filter((t) => !t.open);

  return (
    <>
      <PageHeader title="Messages" lead="Conversations in your vault, newest first." />
      <EmailAlerts />
      <Compose />
      {every.length === 0 && <Empty>No messages yet.</Empty>}
      {open.length > 0 && (
        <ul class="threads">
          {open.map((t) => (
            <ThreadView key={t.root} t={t} today={today} resolve={resolve} />
          ))}
        </ul>
      )}
      {open.length === 0 && all.length > 0 && <Empty>No open threads.</Empty>}
      {between.length > 0 && (
        <Disclosure label={`Between ${AGENT_NAME} and ${CODE_NAME} (${between.length})`}>
          <ul class="threads">
            {between.map((t) => (
              <ThreadView key={t.root} t={t} today={today} resolve={resolve} />
            ))}
          </ul>
        </Disclosure>
      )}
      {closed.length > 0 && (
        <Disclosure label="Resolved threads">
          <ul class="threads">
            {closed.map((t) => (
              <ThreadView key={t.root} t={t} today={today} resolve={resolve} />
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  );
}

const forOwner = (to: unknown) => to === OWNER_ID || to === 'any';
export const involvesOwner = (t: Thread) => t.messages.some((m) => m.fm.from === OWNER_ID || forOwner(m.fm.to));

function Compose() {
  const [to, setTo] = useState(AGENT_ID);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  return (
    <form
      class="card compose"
      aria-label="New message"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        sendMessage(text, { to, subject });
        setText('');
        setSubject('');
      }}
    >
      <div class="compose-row">
        <label class="field-inline">
          <span>To</span>
          <select class="input input-sm" value={to} onChange={(e) => setTo((e.target as HTMLSelectElement).value)}>
            {RECIPIENTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label class="field-inline grow">
          <span class="sr-only">Subject</span>
          <input class="input input-sm" placeholder="Subject (optional)" value={subject} onInput={(e) => setSubject((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      <AutoTextarea label="Message" value={text} onInput={setText} placeholder="Your message…" rows={3} />
      <div class="form-actions">
        <button class="btn btn-accent btn-sm" disabled={!text.trim()}>
          Send
        </button>
        <span class="muted small">Ctrl + Enter to send</span>
      </div>
    </form>
  );
}
