import { b, expect, file, NOW, open, run, test, world } from './kit';
import { v1Fixture } from '../unit/v1-fixture';

const seedV1 = async (p: import('@playwright/test').Page) => p.evaluate(async (d) => {
  const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('adaptive-workout-manager'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), names = [...db.objectStoreNames], t = db.transaction(names, 'readwrite');
  for (const [k, v] of Object.entries(d)) if (['profile', 'settings', 'meta'].includes(k)) { if (v) t.objectStore('kv').put(v, k); } else if (names.includes(k)) for (const r of v as object[]) t.objectStore(k).put(r);
  await new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); }); db.close();
}, v1Fixture() as unknown as Record<string, unknown>);
const dump = async (p: import('@playwright/test').Page) => p.evaluate(async () => { const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('adaptive-workout-manager'); r.onsuccess = () => ok(r.result); }), out: Record<string, unknown> = {}; for (const s of [...db.objectStoreNames]) out[s] = await new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); }); db.close(); return JSON.stringify(out); });

test('upgrades the real v1 in place, and rolls back', async ({ page: p, context, browserName }) => {
  await context.addCookies([{ name: 'v', value: '1', domain: '127.0.0.1', path: '/' }]); await p.goto('./'); await expect.poll(() => p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toContain('adaptive-workout-manager'); await p.waitForTimeout(800); await seedV1(p); await p.reload(); await p.waitForTimeout(500); const before = await dump(p), n = v1Fixture().sessions.length;
  await context.addCookies([{ name: 'v', value: '2', domain: '127.0.0.1', path: '/' }]);
  // The old worker answers the first visits. The new one has to take over by itself within a few openings.
  await expect(async () => { await p.goto('./#/'); await p.reload(); await expect(p.getByRole('heading', { name: 'Everything came with you' })).toBeVisible({ timeout: 1500 }); }).toPass({ timeout: 25000 });
  await expect(p.getByText(String(n), { exact: true }).first()).toBeVisible(); await b(p, 'Next').click(); await b(p, 'Build my plan').click(); await expect(p.locator('.nav')).toBeVisible(); expect(await dump(p)).toBe(before);
  if (browserName === 'chromium') await expect.poll(() => p.evaluate(async () => (await caches.keys()).filter((k) => !k.startsWith('wm-v2-')))).toEqual([]);
  await context.addCookies([{ name: 'v', value: '1', domain: '127.0.0.1', path: '/' }]); await p.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) if (k.startsWith('wm-')) await caches.delete(k); }); await p.goto('./?back'); await p.waitForTimeout(600); expect(await dump(p)).toBe(before);
});
test('first run: three questions, then a session', async ({ page: p }) => {
  await open(p, null); await b(p, 'Set it up, three questions').click(); await b(p, /^Get stronger/).click(); await b(p, '2 days').click(); await b(p, 'Next').click(); await b(p, 'New to it').click(); await b(p, 'Show me the plan').click(); await b(p, 'Looks good').click(); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); expect(await run(p)).toBeGreaterThan(5); await b(p, 'Finish').click(); await expect(p.getByRole('heading', { name: 'What you did' })).toBeVisible();
});
test('backup, erase, restore', async ({ page: p }) => {
  await open(p); await p.goto('./#/me/data'); const dl = p.waitForEvent('download'); await b(p, 'Back up now').click(); const path = '.cache/backup-' + Math.random() + '.json'; await (await dl).saveAs(path); await expect(p.getByText(/^Last backup 1 Mar/)).toBeVisible();
  await b(p, 'Erase everything here').click(); await b(p, 'Erase it').click(); await expect(b(p, 'Set it up, three questions')).toBeVisible(); await p.locator('input[type=file]').setInputFiles(path); await expect(p.getByText(/^9 sessions/)).toBeVisible(); await b(p, 'Replace with this file').click(); await expect(p.locator('.nav')).toBeVisible(); await p.goto('./#/progress/log'); await expect(p.locator('.rows .row')).toHaveCount(9);
});
test('erasing can be taken back from the safety copy', async ({ page: p }) => { await open(p); await p.goto('./#/me/data'); await b(p, 'Erase everything here').click(); await b(p, 'Erase it').click(); await b(p, 'Set it up, three questions').click(); await b(p, /^Get stronger/).click(); await b(p, 'Next').click(); await b(p, 'Show me the plan').click(); await b(p, 'Looks good').click(); await p.goto('./#/me/data'); await b(p, /^9 sessions/).click(); await expect(p.getByText(/9 sessions so far/)).toBeVisible(); });
test('a broken file changes nothing', async ({ page: p }) => { await open(p); await p.goto('./#/me/data'); for (const text of ['', '{', '{"format":"x"}', JSON.stringify({ format: 'workout-v2-backup', schema: 99, data: {} })]) { await p.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text) }); await expect(p.getByText('That file can’t be used')).toBeVisible(); await b(p, 'Close').click(); } await expect(p.getByText(/9 sessions so far/)).toBeVisible(); });
test('works with no connection at all', async ({ page: p, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright cannot take WebKit offline with a service worker'); await open(p); await p.evaluate(() => navigator.serviceWorker.ready); await expect.poll(() => p.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true); await context.setOffline(true); await p.reload(); await expect(b(p, 'Start')).toBeVisible(); await p.goto('./#/explore/library'); await p.getByLabel('Search').fill('pull-up'); await expect(p.getByRole('link', { name: /^Pull-Up/ }).first()).toBeVisible(); await p.goto('./#/ex/pull-up'); await expect(p.getByRole('heading', { name: 'Set up' })).toBeVisible(); await p.goto('./#/me/method'); await expect(p.locator('ol li').first()).toBeVisible();
});
test('two windows stay in step', async ({ page: p, context }) => { await open(p); const q = await context.newPage(); await q.clock.install({ time: new Date(NOW) }); await q.goto('./#/progress/log'); await expect(q.locator('.rows .row')).toHaveCount(9); await p.goto('./#/explore/log'); await b(p, 'Log it').click(); await expect(q.locator('.rows .row')).toHaveCount(10); });
test('two years of training still opens fast', async ({ page: p, browserName }) => {
  const d = world((x) => { const one = x.sessions; x.sessions = Array.from({ length: 320 }, (_, i) => { const s = structuredClone(one[i % 9]), day = new Date(Date.parse('2027-02-26T18:00:00Z') - (319 - i) * 2.2 * 864e5).toISOString(); return { ...s, id: `y${i}`, day: day.slice(0, 10), startedAt: day }; }); }); await open(p, d);
  const t0 = Date.now(); await p.reload(); await expect(b(p, 'Start')).toBeVisible(); expect(Date.now() - t0).toBeLessThan(browserName === 'webkit' ? 4000 : 2500); await b(p, 'Start').click(); await b(p, 'Warm, first set').click();
  const ms = await p.evaluate(async () => { const t = performance.now(); [...document.querySelectorAll('button')].find((x) => x.textContent === 'Done')!.click(); while (!document.querySelector('[role=timer]')) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); return performance.now() - t; }); expect(ms).toBeLessThan(150);
});
void file;
