import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { countSteps } from '../../shared/steps';
import { renderMarkdown, type Resolver } from '../lib/markdown';
import type { Toast } from '../store';
import { useTheme } from '../theme';

const PATHS = {
  check: 'M5 12.5l4.2 4.2L19 7',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
  chevron: 'M9 6l6 6-6 6',
  send: 'M5 12h13M13 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  pen: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M16 16l4 4',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5',
  tasks: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M8.5 12.3l2.5 2.5 4.6-5',
  notes: 'M6 3.5h8l4 4V20.5H6zM9 11h6M9 15h6',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4M9 14.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4',
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function PageHeader({ title, lead, children }: { title: string; lead?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <header class="page-header">
      <div>
        <h1>{title}</h1>
        {lead && <p class="lead">{lead}</p>}
      </div>
      {children && <div class="page-header-tools">{children}</div>}
    </header>
  );
}

export function Section({ title, id, children, aside }: { title: string; id?: string; children: ComponentChildren; aside?: ComponentChildren }) {
  const hid = id ? `${id}-title` : undefined;
  return (
    <section class="section" aria-labelledby={hid}>
      <div class="section-head">
        <h2 id={hid}>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A quiet collapsible block (closed by default). */
export function Disclosure({ label, children, open: initial = false, storageKey }: { label: ComponentChildren; children: ComponentChildren; open?: boolean; storageKey?: string }) {
  const [open, setOpen] = useState(() => {
    if (storageKey) {
      const v = localStorage.getItem(storageKey);
      if (v !== null) return v === '1';
    }
    return initial;
  });
  const toggle = () => {
    setOpen(!open);
    if (storageKey) localStorage.setItem(storageKey, open ? '0' : '1');
  };
  return (
    <div class={`disclosure${open ? ' is-open' : ''}`}>
      <button type="button" class="disclosure-toggle" aria-expanded={open} onClick={toggle}>
        <Icon name="chevron" size={16} />
        <span>{label}</span>
      </button>
      {open && <div class="disclosure-body">{children}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <p class="empty">{children}</p>;
}

/** With `onStep`, the `- [ ]` lines of the text can be ticked. */
export function Markdown({ text, resolve, class: cls = '', onStep }: { text: string; resolve?: Resolver; class?: string; onStep?: (index: number, done: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = renderMarkdown(text, resolve);
  useLayoutEffect(() => {
    const boxes = [...(ref.current?.querySelectorAll<HTMLInputElement>('li input[type=checkbox]') ?? [])];
    // a spelling read differently here and in the file stays read-only
    if (!onStep || boxes.length !== countSteps(text)) return;
    for (const [i, box] of boxes.entries()) {
      box.disabled = false;
      box.setAttribute('aria-label', (box.closest('li')?.textContent ?? '').trim().split('\n')[0] || `Step ${i + 1}`);
      box.onchange = () => onStep(i, box.checked);
    }
  });
  return <div ref={ref} class={`prose ${cls}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div class={`toast${t.link ? ' has-link' : ''}`} key={t.id}>
          {t.text}
          {t.link && (
            <a class="toast-link" href={t.link.href}>
              {t.link.label}
            </a>
          )}
        </div>
      ))}
    </div>
  );
}

/** Textarea that grows with its content; Ctrl/Cmd+Enter submits the form. */
export function AutoTextarea(props: { value: string; onInput: (v: string) => void; placeholder?: string; label: string; rows?: number; disabled?: boolean; autoFocus?: boolean; id?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  useEffect(() => {
    if (props.autoFocus) ref.current?.focus();
  }, []);
  return (
    <textarea
      ref={ref}
      id={props.id}
      class="input textarea"
      aria-label={props.label}
      placeholder={props.placeholder}
      rows={props.rows ?? 2}
      disabled={props.disabled}
      value={props.value}
      onInput={(e) => props.onInput((e.target as HTMLTextAreaElement).value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).form?.requestSubmit();
        }
      }}
    />
  );
}

/** Canvas and theme swatches need the palette in use. */
export const useDark = (): boolean => useTheme() === 'dark';

/** A small round swatch of a theme colour. */
export function ThemeDot({ color }: { color: string }) {
  return <span class="theme-dot" style={{ background: color }} aria-hidden="true" />;
}
