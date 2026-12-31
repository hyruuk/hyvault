/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// `--mode demo`: the public demo, a static page with its server inside (src/demo/).
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    base: demo ? './' : '/',
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    build: { outDir: demo ? 'dist-demo' : 'dist', emptyOutDir: true, target: 'es2022', sourcemap: !demo },
    plugins: demo ? [{
      name: 'demo',
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) => html.replace('/src/main.tsx', '/src/demo/main.ts').replace(/.*rel="manifest".*\n/, '')
          .replace(/<meta name="robots".*>/, '<meta name="description" content="hyvault: a calm place for tasks and notes, kept by your own assistant. A demo with invented data." />'),
      },
    }] : [],
    test: { include: ['test/**/*.test.ts'], environment: 'node' },
  };
});
