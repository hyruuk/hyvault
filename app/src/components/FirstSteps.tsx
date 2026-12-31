import { useState } from 'preact/hooks';
import { byType } from '../lib/data';
import type { Item } from '../../shared/types';
import { Section } from './ui';

const SENTENCE = 'Read AGENTS.md, then let\u2019s have the first conversation.';

/** Shown on Today until the vault holds something of its owner's. */
export function FirstSteps({ items }: { items: Item[] }) {
  const [copied, setCopied] = useState(false);
  if (['task', 'project', 'note', 'capture', 'journal'].some((type) => byType(items, type).length)) return null;
  return (
    <Section title="Start here" id="first-steps">
      <p>Your vault is ready, and empty. Open your assistant in it and say:</p>
      <p class="first-sentence">{SENTENCE}</p>
      <p>
        <button type="button" class="btn btn-sm" onClick={() => navigator.clipboard.writeText(SENTENCE).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </p>
      <p class="muted small">
        It takes about ten minutes. No assistant yet? Press <kbd>C</kbd> and write down what is on your mind, or read{' '}
        <a href="https://github.com/hyruuk/hyvault/blob/main/docs/start.md" target="_blank" rel="noopener noreferrer">how to connect one</a>.
      </p>
    </Section>
  );
}
