import { useEffect, useRef } from 'preact/hooks';
import { setTheme, useTheme, type Theme } from '../theme';
import { EmailAlerts } from './EmailAlerts';
import { Icon } from './ui';

/** These pages are inside the app (src/alone/). */
const APP = import.meta.env.MODE === 'app';

const KEYS: Array<[string, string]> = [
  ['1 2', 'Today, Assistant'],
  ['3 4 5', 'Tasks, Projects, Inbox'],
  ['6 7 8', 'Notes, Graph, Memory'],
  ['/', 'Search'],
  ['C', 'Capture'],
  ['E', 'Edit the open note'],
  ['R', 'Refresh'],
];

export function Settings({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const theme = useTheme();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.open && d.close();
  }, []);
  const choice = (value: Theme, label: string) => (
    <button type="button" class="seg-btn" aria-pressed={theme === value} onClick={() => setTheme(value)}>{label}</button>
  );
  return (
    <dialog ref={ref} class="modal settings-modal" aria-labelledby="settings-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === ref.current && onClose()}>
      <div class="settings">
        <div class="settings-head">
          <h2 id="settings-title">Settings</h2>
          <button type="button" class="btn btn-quiet btn-icon" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </div>
        <section>
          <h3>Colours</h3>
          <div class="seg" role="group" aria-label="Colours">{choice('dark', 'Dark')}{choice('light', 'Light')}</div>
          <p class="muted small">{APP ? 'For these pages. The widget has its own.' : 'For this browser. The phone widget has its own.'}</p>
        </section>
        <section>
          <h3>{APP ? 'Widget and connection' : 'Phone widget'}</h3>
          <p class="muted small">{APP ? 'The widget, the lock screen, and the key of this app.' : 'Everything about the widget is set in its app, on the phone.'}</p>
          {APP && <button type="button" class="btn btn-sm" onClick={() => globalThis.hyvault?.settings()}>Open</button>}
          {import.meta.env.MODE !== 'demo' && !APP && (import.meta.env.VITE_PHONE_APP
            ? <a class="btn btn-sm" href="/hyvault.apk" download>Install or update the app</a>
            : <a class="btn btn-sm" href="https://github.com/hyruuk/hyvault/blob/main/docs/phone.md" target="_blank" rel="noopener noreferrer">How to install the app</a>)}
        </section>
        <section class="settings-keys">
          <h3>Keys</h3>
          <dl>{KEYS.map(([key, what]) => <div key={key}><dt>{key.split(' ').map((k) => <kbd key={k}>{k}</kbd>)}</dt><dd>{what}</dd></div>)}</dl>
        </section>
        {import.meta.env.MODE !== 'demo' && !APP && <section><EmailAlerts /></section>}
      </div>
    </dialog>
  );
}
