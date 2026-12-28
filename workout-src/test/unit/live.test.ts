import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Active } from '../../src/domain/types';
import * as L from '../../src/engine/live';
import { makePlan } from '../../src/engine/planner';
import { buildSession } from '../../src/engine/session';
import { emptyData } from '../../src/store/defaults';
import { lib } from './helpers';

const T = Date.parse('2026-12-28T17:00:00Z'), day = '2026-12-28';
function begin(minutes = 50) {
  const d = emptyData(new Date(T).toISOString()); d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: [], today: day, id: 'p' });
  const b = buildSession(d, lib, day, d.plan.templates[0].id, new Date(T).toISOString(), { minutes }); return { d, st: d.settings, a: L.startActive(b.session, T, { drills: b.drills }) };
}
const done = (a: Active, st: ReturnType<typeof begin>['st'], t: number) => L.goNow(L.finishSet(a, lib, st, t), t);
describe('the live workout', () => {
  it('walks from the warm-up to the end, one set at a time', () => {
    const { a: a0, st } = begin(); let a = L.endWarmup(a0, T), n = 0; const total = a.session.exercises.flatMap((e) => e.sets).length;
    while (L.current(a) && n < 200) { a = done(a, st, T + ++n * 60000); } expect(n).toBe(total); expect(a.at).toBe(-1); expect(a.session.exercises.every((e) => e.sets.every((s) => s.done && s.doneAt))).toBe(true);
  });
  it('keeps effort unknown until it is rated', () => { const { a, st } = begin(); const b = L.finishSet(L.endWarmup(a, T), lib, st, T); expect(b.session.exercises[0].sets[0].rir).toBeNull(); });
  it('undo takes back exactly one step', () => { const { a: a0, st } = begin(), a = L.endWarmup(a0, T), b = L.finishSet(a, lib, st, T + 1000), c = L.undo(b, T + 2000); expect(c.session).toEqual(a.session); expect(c.at).toBe(a.at); expect(c.phase).toBe('set'); });
  it('rest is stored as a moment, so closing the app does not stop it', () => { const { a, st } = begin(); const b = L.finishSet(L.endWarmup(a, T), lib, st, T + 5000); expect(b.phase).toBe('rest'); expect(b.restUntil!).toBeGreaterThan(T + 5000); expect(JSON.parse(JSON.stringify(b))).toEqual(b); });
  it('sharp pain ends the exercise and moves on', () => { const { a, st } = begin(), b = L.hurt(L.endWarmup(a, T), 0, 3, 'knee', lib, st, T); expect(b.at).not.toBe(0); expect(b.session.exercises[0].pain?.level).toBe(3); });
  it('discomfort lowers the rest of the exercise', () => { const { a, st } = begin(), x = L.skipWarmups(L.endWarmup(a, T), T), kg = x.session.exercises[0].sets[0].target.kg!, b = L.hurt(x, 0, 2, 'knee', lib, st, T); expect(b.session.exercises[0].sets.filter((s) => !s.done).every((s) => (s.target.kg ?? 0) < kg)).toBe(true); });
  it('leaving early keeps the first lift and ends in time', () => { const { a } = begin(75), b = L.endWarmup(a, T), r = L.fitTo(b, lib, T + 15 * 60000, T); expect(r.active.session.exercises[0].skipped).toBeFalsy(); expect(L.minutesLeft(r.active, lib)).toBeLessThanOrEqual(17); expect(r.active.hardStop).toBe(T + 15 * 60000); });
  it('survives any order of taps', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 13 }), { maxLength: 60 }), (taps) => {
      const { a: a0, st } = begin(); let a = L.endWarmup(a0, T), t = T; const i = () => Math.max(0, a.at);
      for (const k of taps) { t += 20000; const c = L.current(a);
        if (k <= 4) { if (c) a = L.finishSet(a, lib, st, t); } else if (k === 5) a = L.undo(a, t); else if (k === 6) a = L.rate(a, lib, st, 0, t); else if (k === 7) a = L.goNow(a, t); else if (k === 8) { if (c) a = L.later(a, i(), t); } else if (k === 9) { if (c) a = L.skipExercise(a, i(), t); } else if (k === 10) { if (c) a = L.dropSet(a, i(), t); } else if (k === 11) { if (c) a = L.addSet(a, i(), t); } else if (k === 12) { if (a.offer) a = L.takeOffer(a, t); } else if (c) a = L.hurt(a, i(), 2, undefined, lib, st, t);
        const e = a.at >= 0 ? a.session.exercises[a.at] : null; if (a.at >= 0) expect(e).toBeTruthy(); if (a.at < 0) expect(a.session.exercises.every((x) => x.skipped || x.sets.every((s) => s.done))).toBe(true); for (const x of a.session.exercises) for (const s of x.sets) if (s.done) { expect(s.doneAt).toBeTruthy(); if (s.kg != null) expect(s.kg).toBeGreaterThanOrEqual(0); } }
    }), { numRuns: 200 });
  });
});
