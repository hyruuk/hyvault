// The documentation as a small website, with the public demo in demo/: the Markdown
// files of this repository, as they are, in pages without scripts, behind a front
// page (home.html). A link to a file or a title that does not exist stops the build.
//
//   node scripts/docs.mjs [FOLDER]      dist-site by default

import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const app = join(dirname(fileURLToPath(import.meta.url)), '..'), repo = join(app, '..');
const out = process.argv[2] ?? join(app, 'dist-site');
const SITE = 'https://hyruuk.github.io/hyvault/';
const SOURCE = 'https://github.com/hyruuk/hyvault/blob/main/';

/** In reading order: the file, its page, its name in the menu. */
const PAGES = [
  ['docs/start.md', 'start', 'Set up your vault'],
  ['docs/guide.md', 'guide', 'Using hyvault'],
  ['docs/phone.md', 'phone', 'On your phone'],
  ['app/MOBILE.md', 'online', 'Online'],
  ['docs/agents.md', 'assistant', 'Assistant and data'],
  ['docs/contract.md', 'contract', 'What the assistant may do'],
  ['docs/cli.md', 'cli', 'Command line'],
  ['docs/operations.md', 'maintenance', 'Updates and troubleshooting'],
  ['CHANGELOG.md', 'changelog', 'Changelog'],
].map(([file, page, name]) => ({ file, page, name, text: readFileSync(join(repo, file), 'utf8') }));

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plain = (html) => html.replace(/<[^>]+>/g, '');
/** The address of a title, as on GitHub, so that a link works in both places. */
const slug = (title) => plain(title).replace(/&\w+;/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

const images = new Set(), wanted = [], titles = new Map();

function render({ file, page, text }) {
  const heads = [], ids = new Set();
  const local = (href) => normalize(join(dirname(file), href));
  const link = (href) => {
    if (href.startsWith(SITE)) return href.slice(SITE.length) || './';
    if (/^[a-z]+:/.test(href)) return href;
    const [path, hash = ''] = href.split('#'), to = path ? local(path) : file;
    const target = PAGES.find((p) => p.file === to);
    if (!target) {
      if (!existsSync(join(repo, to))) throw new Error(`${file}: ${href} does not exist`);
      return SOURCE + to + (hash && `#${hash}`);
    }
    if (hash) wanted.push({ file, href, page: target.page, hash });
    return (path ? `${target.page}.html` : '') + (hash && `#${hash}`);
  };
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        let id = slug(html);
        for (let n = 1, first = id; ids.has(id); n++) id = `${first}-${n}`;
        ids.add(id);
        if (depth === 2) heads.push({ id, html: plain(html) });
        return `<h${depth} id="${id}">${depth === 1 ? html : `<a class="here" href="#${id}">${html}</a>`}</h${depth}>\n`;
      },
      link({ href, tokens }) { return `<a href="${escape(link(href))}">${this.parser.parseInline(tokens)}</a>`; },
      image({ href, text }) {
        const from = local(href);
        if (!existsSync(join(repo, from))) throw new Error(`${file}: ${href} does not exist`);
        images.add(from);
        return `<img src="images/${escape(from.split('/').pop())}" alt="${escape(text)}" loading="lazy">`;
      },
      table(token) {
        const row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`;
        return `<div class="table"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>\n`;
      },
    },
  });
  // GitHub has no menu of its own: the row of links under a title is only for it.
  const html = marked.parse(text.replace(/^(# .+\n\n)\[[^\n]+\]\([^\n]+\) · [^\n]+\n/, '$1'));
  titles.set(page, ids);
  return { html, heads };
}

const STYLE = `
@font-face { font-family: Geist; src: url(geist.woff2) format('woff2'); font-weight: 100 900; font-display: swap; }
@font-face { font-family: 'Geist Mono'; src: url(geist-mono.woff2) format('woff2'); font-weight: 100 900; font-display: swap; }
:root { --bg: #100e12; --surface: #19161c; --line: #302b33; --text: #f4eff1; --muted: #b6abb6; --accent: #e1bdc9; --weight: 350; color-scheme: dark; }
@media (prefers-color-scheme: light) { :root { --bg: #f8f3eb; --surface: #fffcf7; --line: #e6dbd3; --text: #282128; --muted: #645862; --accent: #854052; --weight: 400; color-scheme: light; } }
*, *::before, *::after { box-sizing: border-box; }
html { scroll-padding-top: 1.5rem; -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--text); font: var(--weight) 1rem/1.65 Geist, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
a { color: var(--accent); text-underline-offset: .2em; text-decoration-thickness: 1px; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 3px; }
.skip { position: absolute; left: -99rem; } .skip:focus { left: 1rem; top: 1rem; background: var(--surface); padding: .5rem 1rem; }
.layout { display: grid; grid-template-columns: 15rem minmax(0, 44rem); gap: 4rem; max-width: 66rem; margin: 0 auto; padding: 3rem 1.5rem 5rem; }
nav a { display: block; padding: .28rem 0; color: var(--muted); text-decoration: none; }
nav a:hover, nav a[aria-current] { color: var(--text); }
nav .parts { margin: .1rem 0 .5rem; padding-left: .9rem; border-left: 1px solid var(--line); font-size: .875rem; }
nav .name { display: flex; align-items: center; gap: .6rem; margin-bottom: 1.2rem; color: var(--text); font-weight: 550; }
nav .away { margin-top: 1.2rem; }
@media (min-width: 52rem) { .menu { position: sticky; top: 3rem; align-self: start; max-height: calc(100vh - 4rem); overflow-y: auto; } nav summary { color: var(--muted); }
  @supports selector(::details-content) { nav summary { display: none; } nav details::details-content { content-visibility: visible; display: block; } } }
@media (max-width: 51.99rem) {
  .layout { display: block; padding: 1rem 1.25rem 4rem; }
  .menu { border-bottom: 1px solid var(--line); margin-bottom: 1.75rem; padding-bottom: .5rem; }
  nav .name { margin: 0; } nav summary { padding: .6rem 0; color: var(--muted); cursor: pointer; } nav a { padding: .5rem 0; }
}
h1, h2, h3 { line-height: 1.25; font-weight: 600; letter-spacing: -.015em; text-wrap: balance; }
h1 { font-size: 2rem; margin: 0 0 1.25rem; } h2 { font-size: 1.375rem; margin: 3rem 0 .9rem; } h3 { font-size: 1.075rem; margin: 2.1rem 0 .6rem; }
.here { color: inherit; text-decoration: none; } .here:hover { text-decoration: underline; }
p, ul, ol, pre, blockquote, .table { margin: 0 0 1.1rem; } ul, ol { padding-left: 1.3rem; } li { margin: .3rem 0; } li::marker { color: var(--muted); }
strong { font-weight: 600; }
code, pre { font-family: 'Geist Mono', ui-monospace, monospace; font-size: .875em; } code { overflow-wrap: anywhere; }
:not(pre) > code { background: var(--surface); border: 1px solid var(--line); border-radius: 5px; padding: .08em .35em; }
pre { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 1rem 1.1rem; overflow-x: auto; line-height: 1.6; } pre code { font-size: inherit; overflow-wrap: normal; }
blockquote { border-left: 2px solid var(--accent); padding-left: 1.1rem; } blockquote p { margin: 0; }
.table { overflow-x: auto; } table { border-collapse: collapse; width: 100%; font-size: .9375rem; line-height: 1.5; }
th, td { text-align: left; vertical-align: top; padding: .6rem 1.25rem .6rem 0; border-bottom: 1px solid var(--line); } th { color: var(--muted); font-weight: 500; }
img { display: block; max-width: 100%; height: auto; border-radius: 10px; margin: 1.5rem 0; }
footer { display: flex; justify-content: space-between; gap: 2rem; margin-top: 4rem; padding-top: 1.25rem; border-top: 1px solid var(--line); }
`;

const href = ({ page }) => `${page}.html`;
const pages = PAGES.map((p, i) => {
  const { html, heads } = render(p);
  const menu = PAGES.map((q) => `<a href="${href(q)}"${q === p ? ' aria-current="page"' : ''}>${escape(q.name)}</a>`
    + (q === p && p.page !== 'changelog' && heads.length ? `<div class="parts">${heads.map((h) => `<a href="#${h.id}">${h.html}</a>`).join('')}</div>` : '')).join('\n');
  const next = PAGES[i + 1], past = PAGES[i - 1];
  return [p.page, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(p.name)} · hyvault</title>
<meta name="description" content="hyvault: a calm place for your tasks and notes, kept in order by your assistant.">
<link rel="icon" type="image/svg+xml" href="sun.svg">
<link rel="stylesheet" href="docs.css">
</head>
<body>
<a class="skip" href="#text">Skip to the text</a>
<div class="layout">
<nav class="menu" aria-label="Documentation">
<a class="name" href="./"><img src="sun.svg" alt="" width="22" height="22" style="margin:0">hyvault</a>
<details><summary>${escape(p.name)}</summary>
${menu}
<div class="away"><a href="demo/">Try the demo</a><a href="https://github.com/hyruuk/hyvault">GitHub</a></div>
</details>
</nav>
<main id="text">
${html}<footer><span>${past ? `<a href="${href(past)}">← ${escape(past.name)}</a>` : ''}</span><span>${next ? `<a href="${href(next)}">${escape(next.name)} →</a>` : ''}</span></footer>
</main>
</div>
</body>
</html>
`];
});
// The front page is written by hand, and its links are checked like the others.
const home = readFileSync(join(app, 'scripts/home.html'), 'utf8');
for (const [, page, hash] of home.matchAll(/href="([a-z]+)[.]html(?:#([^"]+))?"/g)) {
  if (!titles.has(page)) throw new Error(`home.html: ${page}.html does not exist`);
  if (hash) wanted.push({ file: 'home.html', href: `${page}.html#${hash}`, page, hash });
}
for (const [, name] of home.matchAll(/src="images\/([^"]+)"/g)) images.add(`docs/images/${name}`);
for (const { file, href, page, hash } of wanted) if (!titles.get(page).has(hash)) throw new Error(`${file}: ${href} does not lead to a title`);

mkdirSync(join(out, 'images'), { recursive: true });
writeFileSync(join(out, 'index.html'), home);
for (const [page, html] of pages) writeFileSync(join(out, `${page}.html`), html);
writeFileSync(join(out, 'docs.css'), STYLE.trimStart());
cpSync(join(app, 'public/sun.svg'), join(out, 'sun.svg'));
for (const image of images) cpSync(join(repo, image), join(out, 'images', image.split('/').pop()));
for (const font of ['geist', 'geist-mono']) cpSync(join(app, `node_modules/@fontsource-variable/${font}/files/${font}-latin-wght-normal.woff2`), join(out, `${font}.woff2`));
console.log(`${pages.length + 1} pages in ${out}`);
