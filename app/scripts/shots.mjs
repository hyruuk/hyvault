// Screenshots of every view at desktop and phone widths, light and dark.
//   node scripts/shots.mjs [outDir] [baseUrl]
// Needs a running app (npm run dev) and a Chrome/Chromium (CHROME=/path).
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const out = process.argv[2] ?? 'shots';
const base = process.argv[3] ?? 'http://localhost:8788';
const executablePath = process.env.CHROME ?? '/usr/bin/google-chrome';
// a view is a hash route, e.g. notes, graph, themes/<id>, notes/<encoded path>
const views = (process.env.VIEWS ?? 'today,assistant,tasks,projects,inbox,notes,graph,memory,search').split(',');
const schemes = (process.env.SCHEMES ?? 'light,dark').split(',');
const widths = [
  ['desktop', 1280, 900],
  ['phone', 390, 844],
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
for (const scheme of schemes) {
  for (const [name, width, height] of widths) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', deviceScaleFactor: name === 'phone' ? 2 : 1 });
    // the theme is a choice kept in the browser (src/theme.ts), out of reach on about:blank
    await page.addInitScript((theme) => { try { localStorage.setItem('hyvault.theme', theme); } catch { /* about:blank */ } }, scheme);
    for (const view of views) {
      await page.goto('about:blank');
      await page.goto(`${base}/#/${view}`);
      await page.waitForSelector('main h1', { timeout: 15000 });
      // the graph settles in about two seconds
      await page.waitForTimeout(view.startsWith('graph') ? 3500 : 300);
      const slug = decodeURIComponent(view)
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .slice(0, 40)
        .replace(/-+$/, '');
      const file = `${out}/${slug}-${name}-${scheme}.png`;
      await page.screenshot({ path: file, fullPage: !view.startsWith('graph') });
      console.log(file);
    }
    await page.close();
  }
}
await browser.close();
