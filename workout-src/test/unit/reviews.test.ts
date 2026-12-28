import { describe, expect, it } from 'vitest';
import { context } from '../../src/coach/context';
import { OBSERVERS } from '../../src/coach/observe';
import { opener } from '../../src/coach/choose';
import { asks, known } from '../../src/coach/ask';
import { blockReview, monthReview } from '../../src/coach/reviews';
import { addDays } from '../../src/domain/util';
import { track, whatIf } from '../../src/engine/commit';
import { makePlan } from '../../src/engine/planner';
import { setback, way } from '../../src/engine/returning';
import { strengthBand } from '../../src/engine/trends';
import { emptyData } from '../../src/store/defaults';
import { REMIND, unsaved } from '../../src/store/safety';
import { lib, mkLog, mkSession, T, world, type S } from './helpers';

const x3 = (s: S): S[] => [s, s, s], up = [40, 36, 33, 29, 26, 22].map((ago, i) => mkSession(ago, [mkLog('bench-press', x3({ lb: 100 + i * 5, reps: 6, rir: 2 }))]));
describe('the way back to jumping', () => {
  const at = (n: number) => { const d = world([]); d.coach = { ...d.coach, answers: { 'return-phase': { value: String(n), day: T } } }; return d; };
  it('steps back once after a bad morning, and never below the first step', () => { const d = at(3); d.coach = setback(d, T); expect(way(d, T)).toMatchObject({ at: 2, pausedUntil: null }); const z = at(0); z.coach = setback(z, T); expect(way(z, T).at).toBe(0); });
  it('pauses after two in four weeks, and opens again', () => { const d = at(4); d.coach = setback(d, addDays(T, -10)); d.coach = setback(d, T); expect(way(d, T)).toMatchObject({ at: 2, pausedUntil: addDays(T, 14) }); expect(way(d, addDays(T, 14)).pausedUntil).toBeNull(); });
  it('does not pause when they are far apart', () => { const d = at(4); d.coach = setback(d, addDays(T, -40)); d.coach = setback(d, T); expect(way(d, T).pausedUntil).toBeNull(); });
});
describe('reviews', () => {
  it('looks back at a block with numbers that are in the log', () => {
    const d = world(up); d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: up, today: T, id: 'p' }); expect(blockReview(d, lib, T)).toBeNull();
    d.events = [{ id: 'b', at: '', day: T, type: 'block', data: { from: addDays(T, -42), to: T, had: ['bench-press', 'leg-press'], stalled: ['leg-press'] } }]; const r = blockReview(d, lib, T)!; expect(r.paras.join(' ')).toMatch(/Six sessions/); expect(r.paras.join(' ')).toContain('bench press went from about'); expect(r.paras.join(' ')).toContain('What stalled: leg press'); expect(blockReview(d, lib, addDays(T, 20))).toBeNull();
  });
  it('writes about a month only early in the next one, and only with enough to say', () => { const s = [2, 6, 10, 14, 18].map((n) => ({ ...mkSession(0, [mkLog('bench-press', x3({ lb: 100 + n, reps: 6, rir: 2 }))]), id: `m${n}`, day: `2027-02-${String(n).padStart(2, '0')}`, startedAt: `2027-02-${String(n).padStart(2, '0')}T17:00:00.000Z` })), d = world(s); expect(monthReview(d, lib, '2027-03-03')!.paras[0]).toBe('Five sessions on five days.'); expect(monthReview(d, lib, '2027-03-20')).toBeNull(); expect(monthReview(world(s.slice(0, 2)), lib, '2027-03-03')).toBeNull(); });
});
describe('taking a line back', () => {
  it('silences that kind of line for two months and shows it under what the app knows', () => { const d = world(up); d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: up, today: T, id: 'p' }); const a = opener(d, lib, T); expect(a).not.toBeNull(); d.coach = { ...d.coach, answers: { [`wrong:${a!.type}`]: { value: a!.text, day: T } } }; expect(opener(d, lib, T)?.type).not.toBe(a!.type); expect(known(d, lib, T).some((k) => k.text.includes(a!.text))).toBe(true); });
});
describe('what if', () => {
  it('training more often never lands later, and says nothing without data', () => { const s = [35, 28, 21, 14, 7].map((ago, i) => mkSession(ago, [mkLog('pull-up', x3({ reps: 4 + i }))])), c = { id: 'c', title: '12 pull-ups', metric: 'reps', exerciseId: 'pull-up', value: 12, by: addDays(T, 90), madeOn: T, status: 'active' } as never, d = world(s, { commitments: [c] }), t = track(d, c, T), w = [1, 2, 3].map((n) => whatIf(t, 12, n)![0]); expect(w[0]).toBeGreaterThan(w[1]); expect(w[1]).toBeGreaterThan(w[2]); expect(asks(d, lib, T).find((x) => x.id === 'whatif:c')!.answer().evidence).toHaveLength(3); expect(whatIf(track(world([]), c, T), 12, 2)).toBeNull(); });
});
describe('uncertainty and safety', () => {
  it('the band surrounds the estimate and narrows with evidence', () => { const b = strengthBand(world(up), lib, 'bench-press', up.map((s) => s.day)); expect(b.length).toBeGreaterThan(3); for (const x of b) expect(x.hi).toBeGreaterThan(x.lo); const w = (x: (typeof b)[number]) => x.hi / x.lo; expect(w(b.at(-1)!)).toBeLessThan(w(b[0])); });
  it('counts sessions that are in no backup', () => { const d = world(up); expect(unsaved(d)).toBe(6); d.meta = { ...d.meta, lastBackup: `${up[3].day}T23:00:00.000Z` }; expect(unsaved(d)).toBe(2); expect(unsaved(emptyData('2027-01-01T00:00:00.000Z'))).toBe(0); expect(REMIND).toBeGreaterThan(2); });
});
describe('tests come round again', () => {
  it('brings one up after seven weeks, not before, and not in an easy week', () => { const d = world(up); d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: up, today: T, id: 'p' }); const run = (ago: number) => { d.marks = [{ id: 'm', markId: 'dead-hang-test', value: 48, day: addDays(T, -ago) }] as never; return OBSERVERS.find((x) => x.type === 'test-due')!.run(context(d, lib, T, 12)); }; expect(run(20)).toBeNull(); expect(run(56)!.lines[0]).toContain('48 s'); expect(run(56)!.lines.length).toBeGreaterThanOrEqual(8); expect(run(300)).toBeNull(); });
});
