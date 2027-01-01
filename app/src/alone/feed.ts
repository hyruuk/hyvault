// The hidden page that prepares the widget, and ticks a task there.

import { feed } from '../../functions/lib/feed';
import { checkTask } from '../../functions/lib/check';
import { HttpError } from '../../functions/lib/github';
import { Alone } from './server';

const shell = globalThis.hyvault!;
const alone = new Alone(shell, globalThis.fetch.bind(globalThis));

async function answer(query: string, body: string | null, version: number): Promise<Response> {
  const { timezone, agent = 'agent', agentName: name = 'Assistant' } = await alone.names();
  const url = 'https://app.invalid/widget' + query;
  await alone.sendWaiting();
  if (body === null) return alone.newer(() => feed(new Request(url), alone.gh, alone.ref, version, undefined, timezone, { agent, name }));
  return checkTask(new Request(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }), await alone.writer(), alone.ref, timezone);
}

Object.assign(globalThis, {
  hyvaultAsk: async (id: number, query: string, body: string | null, version: number) => {
    const before = alone.lost;
    /** 503 when GitHub was not reached, whatever became of it on the way: the widget keeps what it shows. */
    const status = (code: number) => (code >= 500 && alone.lost > before ? 503 : code);
    try {
      const res = await answer(query, body, version);
      shell.answer(id, status(res.status), await res.text());
    } catch (err) {
      shell.answer(id, status(err instanceof HttpError ? err.status : 503), '');
    }
  },
});
shell.ready();
