import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';
import { hash } from './src/domain/util.ts';

/** Writes sw.js with the exact list of built files, so an update is always a complete, matching set. */
const serviceWorker = (): Plugin => ({
  name: 'service-worker', apply: 'build', enforce: 'post',
  generateBundle(_o, bundle) {
    const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map')).map((f) => `./${f}`), './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png'].sort();
    const id = hash(files.join() + Object.values(bundle).map((b) => ('code' in b ? b.code : String(b.source))).join()).toString(36);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8').replace('__VERSION__', id).replace('__FILES__', JSON.stringify(files)) });
  },
});
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
export default defineConfig({
  base: './', plugins: [preact(), serviceWorker()], define: { __APP__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  test: { include: ['test/unit/**/*.test.ts', 'test/sim/**/*.test.ts'], testTimeout: 30000 },
} as Parameters<typeof defineConfig>[0]);
