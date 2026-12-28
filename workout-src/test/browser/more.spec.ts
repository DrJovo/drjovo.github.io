import { addDays } from '../../src/domain/util';
import { makePlan } from '../../src/engine/planner';
import { b, expect, file, lib, open, run, test, TODAY, world } from './kit';

/** Four days of many small lifts and little time, so the app has to pair some. */
const packed = () => world((d) => { d.sessions = []; d.profile = { ...d.profile, days: [1, 2, 4, 5], minutes: 45, style: 'muscle' }; d.plan = { ...makePlan({ profile: { ...d.profile, minutes: 75 }, lib, settings: d.settings, injuries: [], sessions: [], today: addDays(TODAY, -7), id: 'q' }), blockStart: addDays(TODAY, -7) }; d.plan.week = { ...d.plan.week, 1: d.plan.templates[2].id }; });
test('small lifts are paired when time is short, and alternate', async ({ page: p }) => {
  await open(p, packed()); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); const seen: string[] = [];
  for (let i = 0; i < 90; i++) { const deck = await p.locator('.deck').innerText(); if (/How hard was the whole session/.test(deck)) break; if (/superset/.test(deck)) seen.push(await p.getByRole('heading', { level: 1 }).innerText()); if (await p.getByRole('heading', { name: 'How many did you get?' }).count()) await p.locator('.sheet .chips button').nth(6).click(); else if (await b(p, 'Done').count()) await b(p, 'Done').click(); else { await p.clock.fastForward(95000); await p.getByRole('button', { name: /^(Go now|Start the set)$/ }).click(); } }
  expect(new Set(seen).size).toBeGreaterThanOrEqual(2); expect(seen.some((x, i) => i > 1 && x === seen[i - 2] && x !== seen[i - 1])).toBe(true); await b(p, 'Finish').click(); await expect(p.getByRole('heading', { name: 'What you did' })).toBeVisible();
});
test('ten minutes, something else, or rest are all one tap away', async ({ page: p }) => {
  await open(p); await b(p, 'Make it easier to start').click(); await expect(p.getByRole('link', { name: /Something different/ })).toBeVisible(); await b(p, /^Rest today/).click(); await expect(p.getByText(/^Rest today\. .* moves to/)).toBeVisible(); await expect(p.getByRole('heading', { name: 'Rest day' })).toBeVisible(); await expect(p.getByRole('link', { name: 'Ten minutes of mobility' })).toBeVisible();
  await b(p, 'Undo').click(); await b(p, 'Make it easier to start').click(); const box = (await b(p, '30 min').boundingBox())!; expect(box.x + box.width).toBeLessThanOrEqual(p.viewportSize()!.width - 16); await b(p, '10 min').click(); await expect(p).toHaveURL(/#\/live/); await b(p, 'Warm, first set').click(); expect(await run(p)).toBeLessThan(9);
});
test('he can call his own reps, and the app settles up', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); for (let i = 0; i < 30 && !(await b(p, 'Your call?').count()); i++) { if (await b(p, 'Done').count()) await b(p, 'Done').click(); else { await p.clock.fastForward(200000); await p.getByRole('button', { name: /^(Go now|Start the set)$/ }).click(); } }
  await b(p, 'Your call?').click(); await p.locator('.sheet .chips button').nth(8).click(); await expect(p.getByRole('button', { name: /^You say \d+$/ })).toBeVisible();
});
test('a coach line can be taken back', async ({ page: p }) => { await open(p); const line = await p.locator('.say').first().innerText(); await p.locator('.say').first().click(); await b(p, 'That’s not right').click(); await expect(p.getByText(line, { exact: true })).toHaveCount(0); await p.goto('./#/me/know'); await expect(p.getByText(/You said this was not right/)).toBeVisible(); });
test('the reminder to back up counts sessions, and goes away after a backup', async ({ page: p }) => { await open(p); await p.getByRole('link', { name: /9 sessions are only on this phone/ }).click(); await expect(p.getByText('Nine sessions not in a backup yet.')).toBeVisible(); const dl = p.waitForEvent('download'); await b(p, 'Back up now').click(); await dl; await p.goto('./#/today'); await expect(p.getByText(/are only on this phone/)).toHaveCount(0); });
test('going back returns to the same place on the page', async ({ page: p }) => {
  await open(p); await p.goto('./#/explore/library'); await expect(p.locator('.rows .row').nth(20)).toBeVisible(); await p.evaluate(() => scrollTo(0, 700)); await p.waitForTimeout(80); await p.evaluate(() => (document.querySelectorAll('.rows a')[14] as HTMLElement).click()); await expect(p.getByRole('heading', { name: 'How to do it' })).toBeVisible(); expect(await p.evaluate(() => scrollY)).toBe(0);
  await p.goBack(); await expect(p.getByRole('heading', { name: 'Exercises' })).toBeVisible(); for (let i = 0; i < 6; i++) await p.clock.fastForward(30); expect(Math.abs((await p.evaluate(() => scrollY)) - 700)).toBeLessThan(5);
});
test('the whole history of a lift is there', async ({ page: p }) => { await open(p); await p.goto('./#/ex/back-squat'); await expect(p.locator('.ledger tr')).toHaveCount(6); await b(p, 'All 9 sessions').click(); await expect(p.locator('.ledger tr')).toHaveCount(9); await expect(p.locator('.chart .band')).toHaveCount(1); });
test('the autumn clock change does not stretch a rest', async ({ page: p }) => {
  await p.clock.install({ time: new Date('2027-11-07T01:55:00-07:00') }); await p.goto('./'); await p.locator('input[type=file]').setInputFiles(file(world((d) => { d.profile.days = [0]; d.plan!.week = { 0: d.plan!.templates[0].id }; d.plan!.blockStart = '2027-11-01'; }))); await b(p, 'Replace with this file').click(); await expect(p.getByText('Restored.')).toBeVisible({ timeout: 20000 });
  await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await b(p, 'Done').click(); await p.clock.fastForward('10:00'); await expect(p.getByRole('button', { name: /^(Go now|Start the set)$/ })).toBeVisible(); await run2(p); await b(p, 'Finish').click(); await expect(p.getByText('Sunday 7 November')).toBeVisible();
});
const run2 = async (p: import('@playwright/test').Page) => { await p.getByRole('button', { name: /^(Go now|Start the set)$/ }).click(); await run(p); };
test('another time zone keeps every session on its own day', async ({ page: p, browserName }) => {
  test.skip(browserName === 'webkit', 'Only Chromium can move a page to another time zone'); await open(p); const days = async () => { await p.goto('./#/progress/log'); await expect(p.locator('.rows .row').first()).toBeVisible(); return p.locator('.rows .row > :last-child').allInnerTexts(); }, before = await days();
  const c = await p.context().newCDPSession(p); await c.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' }).catch(() => undefined); await p.reload(); expect(await days()).toEqual(before);
});
test('a set can be logged with the keyboard alone', async ({ page: p, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit skips links with Tab by default'); await open(p); const to = async (name: string) => { for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); if ((await p.evaluate(() => document.activeElement?.textContent ?? '')) === name) return p.keyboard.press('Enter'); } throw Error(`Tab never reached ${name}`); };
  await to('Start'); await expect(b(p, 'Warm, first set')).toBeVisible(); await to('Warm, first set'); await expect(b(p, 'Done')).toBeVisible(); await to('Done'); await expect(p.getByRole('button', { name: /^(Go now|Start the set)$/ })).toBeVisible();
});
test('logging a set stays quick on a slow phone with two years of data', async ({ page: p, browserName }) => {
  test.skip(browserName === 'webkit', 'Only Chromium can slow the processor'); const big = world((x) => { const one = x.sessions; x.sessions = Array.from({ length: 320 }, (_, i) => { const s = structuredClone(one[i % 9]), day = new Date(Date.parse('2027-02-26T18:00:00Z') - (319 - i) * 2.2 * 864e5).toISOString(); return { ...s, id: `y${i}`, day: day.slice(0, 10), startedAt: day }; }); });
  await open(p, big); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); const c = await p.context().newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 }); const took: number[] = [];
  for (let i = 0; i < 5; i++) { took.push(await p.evaluate(() => { const done = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Done')!, t = performance.now(); done.click(); return new Promise<number>((ok) => { const ch = new MessageChannel(); ch.port1.onmessage = () => ok(performance.now() - t); ch.port2.postMessage(0); }); })); await p.clock.fastForward(200000); const g = p.getByRole('button', { name: /^(Go now|Start the set)$/ }); if (await g.count()) await g.click(); else break; }
  console.log('tap to done, slowed 4x, ms:', took.map((x) => Math.round(x)).join(' ')); expect(Math.max(...took)).toBeLessThan(200);
});
test('a fact can be corrected, not only forgotten', async ({ page: p }) => {
  await open(p, world((d) => { d.facts = [{ id: 'f1', kind: 'note', value: 'Trains before work', source: 'told', at: '2027-02-01T10:00:00.000Z' }]; })); await p.goto('./#/me/know'); await b(p, /Trains before work/).click(); await p.locator('.sheet textarea').fill('Trains after work'); await b(p, 'Save').click(); await expect(p.getByText('Trains after work')).toBeVisible(); await expect(p.getByText('Trains before work')).toHaveCount(0);
  await b(p, 'Undo').click(); await b(p, /Trains before work/).click(); await b(p, 'Forget it').click(); await expect(p.getByText('Trains before work')).toHaveCount(0);
});
test('a timed test has its own stopwatch', async ({ page: p }) => { await open(p); await p.goto('./#/progress/tests'); await b(p, /Dead.?hang/i).click(); await b(p, 'Start timing').click(); await p.clock.fastForward(42000); await b(p, 'Stop').click(); await expect(p.locator('.sheet input')).toHaveValue(/^4[2-4]$/); await b(p, 'Save').click(); await expect(p.getByText(/^4[2-4] s$/)).toBeVisible(); });
