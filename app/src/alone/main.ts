// Entry of the app (`npm run app`): the dashboard, with its server inside.

import '@fontsource-variable/geist';
import '../styles.css';
import { Alone } from './server';

const shell = globalThis.hyvault!;
const alone = new Alone(shell, globalThis.fetch.bind(globalThis));
globalThis.fetch = alone.fetch;

const page = document.querySelector('meta[name=theme-color]')!;
const colour = () => shell.colour(page.getAttribute('content') ?? '');
new MutationObserver(colour).observe(page, { attributes: true });

/** The app's back button: true when it only had to close something. */
Object.assign(globalThis, {
  hyvaultBack: () => {
    const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop();
    if (open?.dispatchEvent(new Event('cancel', { cancelable: true }))) open.close();
    return !!open;
  },
});

async function start() {
  const place = document.getElementById('app')!;
  place.innerHTML = '<div class="loading" aria-busy="true"><span class="loading-dot"></span><span>Opening your vault…</span></div>';
  try {
    globalThis.hyvaultNames = await alone.names();
  } catch (err) {
    place.innerHTML = '<main><div class="page"><div class="notice"><h1>Your vault did not open</h1><p></p>'
      + '<button class="btn" data-do="retry">Retry</button> <button class="btn" data-do="settings">Settings</button></div></div></main>';
    const refused = /github_40[134]/.test((err as { code?: string }).code ?? '');
    place.querySelector('p')!.textContent = refused
      ? 'GitHub refused the key of this app, or the repository is not in it.' : 'GitHub did not answer. Check your connection.';
    place.querySelector<HTMLElement>('[data-do=retry]')!.onclick = () => void start();
    place.querySelector<HTMLElement>('[data-do=settings]')!.onclick = () => shell.settings();
    return;
  }
  place.textContent = '';
  await import('../main');
  colour();
}
void start();
