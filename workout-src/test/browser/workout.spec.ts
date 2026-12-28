import { b, expect, file, open, run, test, world } from './kit';

test('a set takes one tap, and the whole session saves', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); const sets = await run(p); expect(sets).toBeGreaterThan(8);
  await b(p, '7').click(); await b(p, 'Finish').click(); await expect(p.getByRole('heading', { name: 'What you did' })).toBeVisible(); await expect(p.getByText('effort 7 of 10')).toBeVisible();
  await p.waitForTimeout(700); await p.reload(); await expect(p.getByRole('heading', { name: 'What you did' })).toBeVisible(); await p.goto('./#/today'); await expect(p.getByRole('heading', { name: 'Done for today' })).toBeVisible();
});
test('closing the app the moment it finishes loses nothing', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await run(p); await p.evaluate(() => { [...document.querySelectorAll('button')].find((x) => x.textContent === 'Finish')!.click(); location.reload(); });
  await p.waitForTimeout(800); const again = p.getByRole('link', { name: /is open/ }); if (await again.count()) { await again.click(); await b(p, 'Finish').click(); await p.waitForTimeout(800); } await p.goto('./#/progress/log'); await expect(p.locator('.rows .row')).toHaveCount(10); await p.reload(); await expect(p.locator('.rows .row')).toHaveCount(10); await expect(p.getByRole('link', { name: /is open/ })).toHaveCount(0);
});
test('a set can be corrected, rated, and undone', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await b(p, 'More').click(); await b(p, 'Skip the warm-up sets').click();
  await b(p, /^Weight/).click(); await b(p, /^More, by/).click(); await b(p, /^Use /).click(); await b(p, 'Done').click(); await b(p, '1').click(); await expect(p.locator('.ledger tr').last()).toContainText('1 left');
  await b(p, /^Set 1, .* fix$/).click(); await b(p, /^Reps/).click(); await p.locator('.sheet .chips button').nth(3).click(); await b(p, 'Close').click(); await expect(b(p, /^Set 1, .* x 4, fix$/)).toBeVisible();
  await b(p, 'Undo set').click(); await expect(b(p, /^Set 1, .* x 6, fix$/)).toBeVisible(); await b(p, 'Undo set').click();
  await expect(p.locator('.ledger button')).toHaveCount(0); await expect(p.getByText(/^Set 1 of/)).toBeVisible();
});
for (const why of ['Machine taken', 'Don’t have it here', 'It hurts', 'Don’t like it', 'Just something else']) test(`swap: ${why}`, async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); const before = await p.getByRole('heading', { level: 1 }).innerText();
  await b(p, 'Swap').click(); await b(p, new RegExp(`^${why}`)).click(); await p.locator('.sheet .row').first().click(); await expect(p.locator('dialog')).toHaveCount(0); expect(await p.getByRole('heading', { level: 1 }).innerText()).not.toBe(before); await b(p, 'Undo').click(); await expect(p.getByRole('heading', { level: 1 })).toHaveText(before);
});
test('pain mid-set lowers the weight, and sharp pain ends the exercise', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await b(p, 'More').click(); await b(p, 'Skip the warm-up sets').click(); const kg = parseFloat(await p.locator('.num').first().innerText()), name = await p.getByRole('heading', { level: 1 }).innerText();
  await b(p, 'Hurts').click(); await b(p, 'Knee').click(); await b(p, /^Painful/).click(); await b(p, 'Carry on lighter').click(); expect(parseFloat(await p.locator('.num').first().innerText())).toBeLessThan(kg);
  await b(p, 'Hurts').click(); await b(p, /^Sharp or sudden/).click(); await b(p, 'Next exercise').click(); expect(await p.getByRole('heading', { level: 1 }).innerText()).not.toBe(name);
});
test('closing the app during rest loses nothing', async ({ page: p, context }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await b(p, 'More').click(); await b(p, 'Skip the warm-up sets').click(); await b(p, 'Done').click(); await p.close();
  const q = await context.newPage(); await q.clock.install({ time: new Date('2027-03-01T16:31:00-08:00') }); await q.goto('./'); await expect(q.getByRole('link', { name: /is open/ })).toBeVisible(); await q.getByRole('link', { name: /is open/ }).click(); await expect(q.getByRole('timer')).toHaveText(/^1:\d\d$|^2:\d\d$|^\d\d s$/); await expect(q.locator('.ledger button')).toHaveCount(1);
});
test('the rest timer is right after the phone was locked', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await b(p, 'More').click(); await b(p, 'Skip the warm-up sets').click(); await b(p, 'Done').click(); await p.clock.fastForward('10:00'); await expect(p.getByRole('timer')).toHaveText('Ready');
});
test('only the first exercise, then stop or keep going', async ({ page: p }) => {
  await open(p); await b(p, 'Make it easier to start').click(); await b(p, /^Only /).click(); await run(p); await expect(p.getByRole('heading', { name: 'That was the deal' })).toBeVisible(); await b(p, 'Keep going').click(); await expect(p.getByText(/^(Set|Warm-up) 1 of/)).toBeVisible(); await p.locator('.rail').click(); expect(await p.locator('.sheet .row').count()).toBeGreaterThan(3);
});
test('leaving early trims the rest and keeps the clock honest', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await p.locator('.rail').click(); await b(p, 'I have to leave soon').click(); await b(p, '15 min').click(); await expect(p.getByText(/Left out|already fits/)).toBeVisible(); await expect(p.getByText('done by 4:45 PM')).toBeVisible();
});
test('another place and less time rebuild the session', async ({ page: p }) => {
  await open(p); const first = await p.locator('.rows').first().innerText(); await b(p, 'Gym').click(); await b(p, 'Dorm or bedroom').click(); await b(p, '20 min').click(); await b(p, 'Use this today').click(); expect(await p.locator('.rows').first().innerText()).not.toBe(first); await expect(p.getByText('Bench Press')).toHaveCount(0);
});
test('a circuit goes around, and everything is logged', async ({ page: p }) => {
  await open(p); await p.goto('./#/explore/quick/push'); await b(p, 'Change').click(); await b(p, 'Circuit').click(); await b(p, 'Show me').click(); await b(p, 'Start').click(); const h = p.getByRole('heading', { level: 1 }), one = await h.innerText(); await b(p, 'Done').click(); expect(await h.innerText()).not.toBe(one); await p.clock.fastForward(20000); await b(p, 'Start the set').click(); await run(p); await b(p, 'Finish').click(); await expect(p.getByRole('heading', { name: 'What you did' })).toBeVisible();
});
test('midnight during a workout keeps it on the day it began', async ({ page: p }) => {
  await open(p); await p.clock.fastForward('07:15:00'); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await p.clock.fastForward('00:30:00'); await run(p); await b(p, 'Finish').click(); await expect(p.getByText('Monday 1 March')).toBeVisible();
});
test('a slip of the thumb is caught', async ({ page: p }) => {
  await open(p); await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await b(p, 'More').click(); await b(p, 'Skip the warm-up sets').click(); await b(p, /^Weight/).click(); for (const k of ['1', '8', '5', '0']) await p.locator('.pad').getByRole('button', { name: k, exact: true }).click(); await b(p, /^Use /).click(); await b(p, 'Done').click(); await expect(p.getByText('Is that right?')).toBeVisible(); await b(p, 'Fix it').click(); await b(p, 'Close').click();
});
test('days without a plan entry say what is next', async ({ page: p }) => { await open(p, world()); await p.clock.fastForward('24:00:00'); await p.reload(); await expect(p.getByRole('heading', { name: 'Rest day' })).toBeVisible(); await expect(p.getByText(/^Next is/)).toBeVisible(); });
test('a workout past midnight on the night the clocks change belongs to the day it started', async ({ page: p }) => {
  await p.clock.install({ time: new Date('2027-03-13T23:40:00-08:00') }); await p.goto('./'); await p.locator('input[type=file]').setInputFiles(file(world((d) => { d.profile.days = [6]; d.plan!.week = { 6: d.plan!.templates[0].id }; }))); await b(p, 'Replace with this file').click(); await expect(p.getByText('Restored.')).toBeVisible({ timeout: 20000 });
  await b(p, 'Start').click(); await b(p, 'Warm, first set').click(); await p.clock.fastForward('03:00:00'); await run(p); await b(p, 'Finish').click(); await expect(p.getByRole('heading', { name: 'What you did' })).toBeVisible(); await expect(p.getByText('Saturday 13 March')).toBeVisible();
  await p.goto('./#/today'); await expect(p.getByText('Sunday 14 March')).toBeVisible();
});
