import { readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import type { AppData, Exercise, Session, SetLog } from '../../src/domain/types';
import { addDays } from '../../src/domain/util';
import { makeLib } from '../../src/engine/lib';
import { makePlan } from '../../src/engine/planner';
import { makeBackup } from '../../src/store/backup';
import { emptyData } from '../../src/store/defaults';

export const lib = makeLib(JSON.parse(readFileSync('src/content/library.json', 'utf8')) as Exercise[]);
/** Monday, half past four in the afternoon in Los Angeles. */
export const NOW = '2027-03-01T16:30:00-08:00', TODAY = '2027-03-01';
const LB = 0.45359237;
export const set = (lb: number | null, reps: number, rir: number | null = 2): SetLog => ({ id: `x${Math.random()}`, kind: 'work', done: true, quality: 'normal', target: { reps, ...(lb ? { kg: lb * LB } : {}) }, reps, ...(lb ? { kg: lb * LB } : {}), rir, ...(rir != null ? { rirSource: 'rated' as const } : {}), doneAt: '2027-02-01T18:00:00.000Z' });
export const session = (ago: number, rows: [string, SetLog[]][], o: Partial<Session> = {}): Session => { const day = addDays(TODAY, -ago); return { id: `s${ago}`, day, name: 'Full body A', kind: 'plan', status: 'done', startedAt: `${day}T18:00:00.000Z`, finishedAt: `${day}T18:50:00.000Z`, minutes: 50, exercises: rows.map(([exerciseId, sets], i) => ({ id: `e${ago}${i}`, exerciseId, role: i ? 'secondary' : 'main', restSec: 120, sets, repRange: [5, 8] })), ...o }; };
/** A fictional lifter with nine sessions and a plan for Mondays, Wednesdays and Fridays. */
export function world(change: (d: AppData) => void = () => undefined): AppData {
  const d = emptyData('2027-01-01T00:00:00.000Z'); d.profile = { ...d.profile, kg: 75, weekMin: 2 }; d.meta = { ...d.meta, onboarded: true, upgradeSeen: true };
  d.sessions = [21, 19, 17, 14, 12, 10, 7, 5, 3].map((ago, i) => session(ago, [['back-squat', [set(135 + i * 5, 5), set(135 + i * 5, 5), set(135 + i * 5, 5, 1)]], ['bench-press', [set(95 + i * 2.5, 6), set(95 + i * 2.5, 6)]], ['lat-pulldown', [set(80, 10), set(80, 10)]]]));
  d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: d.sessions, today: addDays(TODAY, -7), id: 'p' }); d.plan.blockStart = addDays(TODAY, -7); change(d); return d;
}
export const file = (d: AppData) => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(makeBackup(d, '2.0.0', '2027-03-01T00:00:00.000Z'))) });
export const b = (p: Page, name: string | RegExp, exact = true) => p.getByRole('button', { name, exact }).first();
export async function open(p: Page, d: AppData | null = world()) {
  await p.clock.install({ time: new Date(NOW) }); await p.goto('./'); await expect(p.getByRole('heading', { level: 1 })).toBeVisible(); if (!d) return;
  await p.locator('input[type=file]').setInputFiles(file(d)); await b(p, 'Replace with this file').click(); await expect(p.getByText('Restored.')).toBeVisible({ timeout: 20000 }); await p.clock.fastForward(7000);
}
/** Taps through the open workout. Returns the number of sets finished. */
export async function run(p: Page, max = 80): Promise<number> {
  await expect(p.getByText(/^(Set|Warm-up) \d+ of/)).toBeVisible(); let n = 0; for (let i = 0; i < max * 2; i++) {
    const h = await p.locator('.deck').innerText(); if (/How hard was the whole session/.test(h)) return n;
    if (await p.getByRole('heading', { name: 'How many did you get?' }).count()) { await p.locator('.sheet .chips button').nth(6).click(); n++; continue; }
    if (await b(p, 'Done').count()) { await b(p, 'Done').click(); if (!(await p.getByRole('heading', { name: 'How many did you get?' }).count())) n++; } else if (await b(p, 'Start the timer').count()) { await b(p, 'Start the timer').click(); await p.clock.fastForward(20000); await b(p, 'Stop here').click(); n++; } else { await p.clock.fastForward(95000); await p.getByRole('button', { name: /^(Go now|Start the set)$/ }).click(); }
  } return n;
}
/** Every test fails on a console error or a request to another host. */
export const test = base.extend<{ clean: void }>({ clean: [async ({ page }, use) => { const bad: string[] = []; page.on('pageerror', (e) => bad.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) bad.push(m.text()); }); page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1:4199|data:|blob:)/.test(r.url())) bad.push(`outside request: ${r.url()}`); }); await use(); expect(bad).toEqual([]); }, { auto: true }] });
export { expect };
