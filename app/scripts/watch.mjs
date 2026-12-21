// Rebuild the front end when a source file changes (used by `npm run dev`).
// Polls modification times instead of using inotify, so it works even when
// the machine has no file watches left.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';

const ROOTS = ['src', 'shared', 'index.html'];

function stamp() {
  let latest = 0;
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) for (const n of readdirSync(p)) walk(join(p, n));
    else latest = Math.max(latest, st.mtimeMs);
  };
  for (const r of ROOTS) walk(r);
  return latest;
}

let last = stamp();
let running = false;
setInterval(async () => {
  if (running) return;
  const now = stamp();
  if (now === last) return;
  last = now;
  running = true;
  try {
    await build({ logLevel: 'warn' });
    console.log(`[watch] rebuilt ${new Date().toLocaleTimeString()}`);
  } catch (e) {
    console.error('[watch] build failed:', e.message);
  } finally {
    running = false;
  }
}, 500);
