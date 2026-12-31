import { AGENT_ID, AGENT_NAME } from '../roles';
import { useState } from 'preact/hooks';
import type { Item } from '../../shared/types';
import { sendMessage } from '../lib/actions';
import { fileTitle, linkResolver, threads } from '../lib/data';
import { clock, useStore } from '../store';
import { RECIPIENTS, ThreadView } from './ThreadView';
import { AutoTextarea } from './ui';

export function AskFile({ item, onClose }: { item: Item; onClose: () => void }) {
  const note = item.type === 'note';
  const [to, setTo] = useState(AGENT_ID);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const items = useStore().snap!.items;
  const discussions = threads(items).filter((t) => t.messages.some((m) => (note ? m.fm.note_path : m.fm.task_path) === item.path));
  const resolve = linkResolver(items);
  const today = clock().date;

  return (
    <div class="task-panel ask-task" onKeyDown={(e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!sending) onClose();
      }
    }}>
      <form aria-label={note ? `Comment for ${AGENT_NAME}` : 'Ask about this task'} onSubmit={async (e) => {
        e.preventDefault();
        if (sending || !text.trim()) return;
        setSending(true);
        setNotice('');
        const ok = await sendMessage(text, { to, subject: fileTitle(item), ...(note ? { note: item } : { task: item }) });
        setSending(false);
        if (ok) setText('');
        setNotice(ok ? 'Saved to Messages. Replies will appear here too.' : 'Could not send. Your draft is still here.');
      }}>
        <fieldset disabled={sending}>
          {note ? <strong>Comment for {AGENT_NAME}</strong> : <label class="field-inline">
            To
            <select class="input input-sm" value={to} onChange={(e) => setTo(e.currentTarget.value)}>
              {RECIPIENTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>}
          <AutoTextarea autoFocus label={note ? `Comment for ${AGENT_NAME}` : 'Question'} value={text} onInput={(value) => { setText(value); setNotice(''); }} placeholder={note ? 'What should Assistant do with this note?' : 'What would you like to ask?'} rows={3} />
          <p class="muted small">{note ? `${AGENT_NAME} will see the saved note and your request on its next vault check.` : 'Includes a link to this task. The recipient can reply when they check the vault.'}</p>
          <div class="form-actions">
            <button class="btn btn-sm btn-accent" disabled={!text.trim()}>{sending ? 'Saving…' : 'Send'}</button>
            <button type="button" class="btn btn-sm btn-quiet" onClick={onClose}>Close</button>
          </div>
        </fieldset>
        <p class="small" role="status">{notice}</p>
      </form>
      {discussions.length > 0 && (
        <ul class="threads">
          {discussions.map((t) => <ThreadView key={t.root} t={t} today={today} resolve={resolve} />)}
        </ul>
      )}
    </div>
  );
}
