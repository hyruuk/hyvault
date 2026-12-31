/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Three ways to build the same pages:
//   (none)        the dashboard online or on a computer, with its server in functions/
//   --mode demo   the public demo, a static page with its server and a vault inside (src/demo/)
//   --mode app    the pages of the app, with their server inside (src/alone/)
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo', app = mode === 'app';
  const entry = demo ? '/src/demo/main.ts' : '/src/alone/main.ts';
  return {
    base: demo ? './' : '/',
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    build: {
      outDir: demo ? 'dist-site/demo' : app ? '../android/pages' : 'dist', emptyOutDir: true, target: 'es2022', sourcemap: !demo && !app,
      ...(app ? { rollupOptions: { input: ['index.html', 'src/alone/feed.html'] } } : {}),
    },
    plugins: demo || app ? [{
      name: 'server-inside',
      transformIndexHtml: {
        order: 'pre' as const,
        handler: (html: string) => html.replace('/src/main.tsx', entry).replace(/.*rel="manifest".*\n/, '')
          .replace(/<meta name="robots".*>/, demo ? '<meta name="description" content="hyvault: a calm place for tasks and notes, kept in order by your own assistant. A demo with invented data." />' : ''),
      },
    }] : [],
    test: { include: ['test/**/*.test.ts'], environment: 'node' },
  };
});
