// Entry of the public demo (`npm run demo`). The dashboard itself never loads this folder.

import history from '../../demo/history.txt?raw';
import vault from '../../demo/vault.txt?raw';
import './demo.css';
import { MemoryGitHub } from './github';
import { demoFetch } from './server';
import { demoVault } from './vault';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const { files, past } = demoVault(vault, history, zone);
globalThis.fetch = demoFetch(new MemoryGitHub(files, past), globalThis.fetch.bind(globalThis));

const note = document.createElement('aside');
note.className = 'demo-note';
note.innerHTML = 'A demo with an invented vault. Try anything: it stays in this page and is gone when you reload. '
  + '<a href="https://github.com/hyruuk/hyvault/blob/main/docs/start.md">Set up yours</a>';
document.body.prepend(note);

void import('../main');
