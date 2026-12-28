// Opens the app from source in a phone-sized browser with a fixed clock. Used for looking at screens, never shipped.
import { readFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'vite';
export async function look({ at = '2026-12-28T16:20:00', backup, width = 393, height = 852, dark = false, engine = 'chromium', setup } = {}) {
  const server = await createServer({ configFile: './vite.config.ts', server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' }); await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`, browser = await (engine === 'webkit' ? webkit : chromium).launch(), ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light', hasTouch: true, isMobile: engine !== 'webkit' });
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); await page.clock.install({ time: new Date(at) });
  await page.goto(url); await page.waitForFunction(() => window.store?.data);
  if (backup) await page.evaluate(async (t) => { const { readBackup } = await import('/src/store/backup.ts'); const r = readBackup(t, new Date().toISOString()); if (!r.ok) throw Error(r.error); await window.store.replace(r.data, 'look'); }, readFileSync(backup, 'utf8'));
  if (setup) await page.evaluate(setup); await page.waitForTimeout(150);
  const taken = [];
  return { page, url, errors, shot: async (path, full = false) => { await page.waitForTimeout(260); taken.push((await page.screenshot({ path, fullPage: full, animations: 'disabled' })).toString('base64')); },
    /** All screenshots so far, side by side in one picture. */
    sheet: async (path) => { const p = await browser.newPage({ viewport: { width: (width + 12) * taken.length, height: 400 } }); await p.setContent(`<body style="margin:0;display:flex;gap:12px;align-items:start;background:#888">${taken.map((b) => `<img width=${width} src="data:image/png;base64,${b}">`).join('')}`); await p.screenshot({ path, fullPage: true }); taken.length = 0; await p.close(); }, go: async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(200); }, close: async () => { await browser.close(); await server.close(); } };
}
