import { AGENT_ID, AGENT_NAME } from '../roles';
// Quick capture, from anywhere (key `c`, or “+ Noter”): a few words go to
// the inbox as a capture (with an optional hint for filing), or straight to
// Assistant as a message.

import { useEffect, useRef, useState } from 'preact/hooks';
import { addCapture, sendMessage, type CaptureHint } from '../lib/actions';
import { toast } from '../store';

type Hint = CaptureHint | 'agent';

const HINTS: Array<[Hint, string]> = [
  ['task', 'task'],
  ['note', 'idea'],
  ['journal', 'journal'],
  ['agent', `to ${AGENT_NAME}`],
];

/** A text that could not be saved. The window opens again with it. */
let unsent: { text: string; hint: Hint | null } | null = null;

export function QuickCapture({ onClose, onFail }: { onClose: () => void; onFail: () => void }) {
  const [back] = useState(unsent);
  const ref = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(back?.text ?? '');
  const [hint, setHint] = useState<Hint | null>(back?.hint ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    unsent = null;
    if (d && !d.open) d.showModal();
    area.current?.focus();
    // closing it (not only removing it) gives the focus back to where it was
    return () => d?.open && d.close();
  }, []);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight + 2, 96)}px`;
  }, [text]);

  const save = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    onClose();
    if (hint === 'agent') {
      const ok = await sendMessage(t, { to: AGENT_ID });
      if (ok) return toast(`Sent to ${AGENT_NAME}.`, 4500, { href: '#/assistant', label: 'view' });
    } else {
      const path = await addCapture(t, hint ?? undefined);
      if (path) return toast('Saved to inbox.', 4500, { href: '#/inbox', label: 'view' });
    }
    unsent = { text, hint };
    onFail();
  };

  return (
    <dialog
      ref={ref}
      class="modal capture-modal"
      aria-labelledby="capture-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <form
        class="capture-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        onKeyDown={(e) => {
          // Ctrl+Enter saves wherever the focus is in the form (a hint chip too)
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void save();
          }
        }}
      >
        <h2 id="capture-title" class="capture-title">
          Capture
        </h2>
        <label class="sr-only" for="capture-text">
          Capture
        </label>
        <textarea
          id="capture-text"
          ref={area}
          class="input textarea capture-area"
          placeholder={`An idea, a task, a message for ${AGENT_NAME}…`}
          value={text}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
        {back && <p class="muted small" role="alert">Not saved. Your text is still here.</p>}
        <div class="chips capture-hints" role="group" aria-label="Type (optional)">
          {HINTS.map(([h, label]) => (
            <button type="button" key={h} class="chip" aria-pressed={hint === h} onClick={() => setHint(hint === h ? null : h)}>
              {label}
            </button>
          ))}
        </div>
        <div class="form-actions">
          <button class="btn btn-accent" disabled={!text.trim() || busy}>
            {hint === 'agent' ? `Send to ${AGENT_NAME}` : 'Capture'}
          </button>
          <button type="button" class="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <span class="muted small form-tip">{hint === 'agent' ? `A message for ${AGENT_NAME}.` : 'Saved to your inbox for later.'} Ctrl+Enter</span>
        </div>
      </form>
    </dialog>
  );
}
