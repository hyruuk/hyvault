import { OWNER_ID, AGENT_ID, AGENT_NAME, CODE_NAME } from '../roles';
import { useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { markDone, sendMessage } from '../lib/actions';
import { incoming, who, type Thread } from '../lib/data';
import { when } from '../lib/format';
import type { Resolver } from '../lib/markdown';
import { excerpt } from '../lib/text';
import { AutoTextarea, Markdown } from './ui';

export const RECIPIENTS: Array<[string, string]> = [
  [AGENT_ID, AGENT_NAME],
  ['code', CODE_NAME],
  ['any', 'Any vault agent'],
];

/** Older messages show as a one-line excerpt, long ones are clamped; both open on demand. */
export function MessageBody({ body, resolve, older }: { body: string; resolve: Resolver; older: boolean }) {
  const long = body.length > 500 || body.split('\n').length > 8;
  const [open, setOpen] = useState(false);
  if (!body.trim()) return <p class="muted">(no text)</p>;
  if (older && !open && body.length > 140)
    return (
      <p class="tmsg-excerpt">
        {excerpt(body, 140)}{' '}
        <button type="button" class="link-btn" onClick={() => setOpen(true)}>
          Read
        </button>
      </p>
    );
  return (
    <>
      <Markdown text={body} resolve={resolve} class={`tmsg-body${long && !open ? ' is-clamped' : ''}`} />
      {long && (
        <button type="button" class="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  );
}

export function ThreadView({ t, today, resolve }: { t: Thread; today: string; resolve: Resolver }) {
  const [sending, setSending] = useState(false);
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const last = t.messages[t.messages.length - 1];
  // answer the latest message not written by Owner
  const answerTo: Item = [...t.messages].reverse().find((m) => m.fm.from !== OWNER_ID) ?? last;
  const openForOwner = t.messages.filter((m) => m.fm.status === 'open' && incoming(m));
  const waitingForThem = t.open && openForOwner.length === 0;

  return (
    <li class={`card thread${t.open ? '' : ' is-closed'}`}>
      <h2 class="thread-subject">{t.subject}</h2>
      <ol class="thread-messages">
        {t.messages.map((m, i) => (
          <li key={m.path} class={`tmsg${m.fm.from === OWNER_ID ? ' is-mine' : ''}`}>
            <p class="tmsg-head">
              <span class="tmsg-from">{who(m.fm.from)}</span>
              <span class="muted">
                {' '}
                → {who(m.fm.to)} · {when(String(m.fm.created ?? ''), today)}
                {m.fm.status === 'done' ? ' · resolved' : ''}
              </span>
            </p>
            <MessageBody body={m.body} resolve={resolve} older={i < t.messages.length - 1} />
          </li>
        ))}
      </ol>
      {replying ? (
        <form
          class="reply"
          onSubmit={async (e) => {
            e.preventDefault();
            if (sending || !text.trim()) return;
            setSending(true);
            const sent = await sendMessage(text, { replyTo: answerTo });
            setSending(false);
            if (sent) {
              setText('');
              setReplying(false);
            }
          }}
        >
          <AutoTextarea disabled={sending} label={`Reply to “${t.subject}”`} value={text} onInput={setText} placeholder="Your reply…" autoFocus />
          <div class="form-actions">
            <button class="btn btn-accent btn-sm" disabled={sending || !text.trim()}>Send</button>
            <button type="button" class="btn btn-quiet btn-sm" disabled={sending} onClick={() => setReplying(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div class="message-actions">
          <button type="button" class="btn btn-quiet btn-sm" onClick={() => setReplying(true)}>
            Reply
          </button>
          {openForOwner.length > 0 && (
            <button type="button" class="btn btn-quiet btn-sm" onClick={() => markDone(openForOwner, t.subject)}>
              Mark as resolved
            </button>
          )}
          {waitingForThem && <span class="muted small">Awaiting reply</span>}
        </div>
      )}
    </li>
  );
}
