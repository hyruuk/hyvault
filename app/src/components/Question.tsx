import { useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { answer, markDone, sendMessage } from '../lib/actions';
import { aboutItems, choicesOf, fileHref, fileTitle, linkResolver, who } from '../lib/data';
import { when } from '../lib/format';
import { useStore } from '../store';
import { MessageBody } from './ThreadView';
import { AutoTextarea } from './ui';

/** An open message to the owner: ready answers to tap when it has `choices`, a reply otherwise. */
export function Question({ m, today }: { m: Item; today: string }) {
  const items = useStore().snap!.items;
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const subject = String(m.fm.subject ?? '');
  const choices = choicesOf(m);
  const about = aboutItems(items, m);
  const run = async (job: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    // on success the message closes and this card goes away
    if (!(await job())) setBusy(false);
  };
  return (
    <li class="message question" aria-busy={busy}>
      <div class="message-head">
        <span class="message-from">{who(m.fm.from)}</span>
        <span class="muted">{when(String(m.fm.created ?? ''), today)}</span>
      </div>
      <h3 class="message-subject">{subject}</h3>
      {m.body.trim() && <MessageBody body={m.body} resolve={linkResolver(items, m)} older={false} />}
      {about.length > 0 && (
        <p class="question-about">
          {about.map((it) => (
            <a key={it.path} href={fileHref(it)}>{fileTitle(it)}</a>
          ))}
        </p>
      )}
      {choices.length > 0 && !replying && (
        <div class="question-choices" role="group" aria-label={`Answers to “${subject}”`}>
          {choices.map((c) => (
            <button type="button" key={c} class="btn btn-sm" disabled={busy} onClick={() => run(() => answer(m, c))}>
              {c}
            </button>
          ))}
        </div>
      )}
      {replying ? (
        <form
          class="reply"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void run(() => sendMessage(text, { replyTo: m }));
          }}
        >
          <AutoTextarea label={`Reply to “${subject}”`} value={text} onInput={setText} placeholder="Your reply…" autoFocus disabled={busy} />
          <div class="form-actions">
            <button class="btn btn-accent btn-sm" disabled={busy || !text.trim()}>Send</button>
            <button type="button" class="btn btn-quiet btn-sm" disabled={busy} onClick={() => setReplying(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div class="message-actions">
          <button type="button" class="btn btn-quiet btn-sm" disabled={busy} onClick={() => setReplying(true)}>
            {choices.length ? 'Something else…' : 'Reply'}
          </button>
          <button type="button" class="btn btn-quiet btn-sm" disabled={busy} onClick={() => run(() => markDone([m], subject))}>
            {choices.length ? 'Skip' : 'Got it'}
          </button>
        </div>
      )}
    </li>
  );
}
