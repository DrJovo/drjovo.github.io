import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Role } from '../../src/domain/types';
import { defaultSettings, fromUnit, grid, LB, loadBar, plateChange, platesPerSide, roundLoad, showAmount, showLoad, showNum } from '../../src/domain/units';
import { addDays, diffDays, weekday, weekStart } from '../../src/domain/util';
import { closeSession, records } from '../../src/engine/finish';
import { exOf } from '../../src/engine/lib';
import { makePlan, templateMinutes, volumeOf } from '../../src/engine/planner';
import { adjustRest, painHold, prescribe, targetRir, warmups } from '../../src/engine/progress';
import { impossiblePace, oddEntry } from '../../src/engine/quality';
import { buildSession, deloadSignals, swapOptions, trainingStop } from '../../src/engine/session';
import { effortBias, estimate } from '../../src/engine/strength';
import { plannedFor, repairWeek } from '../../src/engine/week';
import { ctxOf, lbs, lib, mkLog, mkSession, T, world, type S } from './helpers';

const st = defaultSettings('lb'), bench = exOf(lib, 'bench-press'), slot = { role: 'main' as const, sets: 3, repRange: [5, 8] as [number, number], restSec: 150 };
const x3 = (s: S): S[] => [s, s, s];
const rx = (sessions: Parameters<typeof world>[0], ex = 'bench-press', o = {}, sl: { role: Role; sets: number; repRange: [number, number]; restSec: number } = slot) => prescribe(exOf(lib, ex), sl, ctxOf(world(sessions), o));
const acc = { role: 'accessory' as const, sets: 3, repRange: [8, 12] as [number, number], restSec: 75 };
const plan = (p = {}) => { const d = world([]); d.profile = { ...d.profile, ...p }; d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: d.injuries, sessions: [], today: '2027-02-22', id: 'p' }); return d; };

describe('units and plates', () => {
  it('round-trips pounds through kilograms', () => { for (let lb = 2.5; lb < 700; lb += 2.5) expect(showNum(fromUnit(lb, 'lb'), 'lb')).toBe(String(lb)); });
  it('works out plates in both units', () => { expect(platesPerSide(100 * LB, 45 * LB, st.plates)!.map(lbs)).toEqual([25, 2.5]); expect(platesPerSide(20, 20, [20, 10])).toEqual([]); expect(platesPerSide(61.25, 20, [20, 10])).toBeNull(); const kg = defaultSettings('kg'); expect(platesPerSide(82.5, 20, kg.plates)).toEqual([25, 5, 1.25]); });
  it('says only what to change on the bar', () => { expect(plateChange([25, 2.5], [25, 5])).toEqual({ off: [2.5], on: [5] }); expect(plateChange([25], [25])).toEqual({ off: [], on: [] }); expect(plateChange([], [45, 5])).toEqual({ off: [], on: [45, 5] }); });
  it('writes amounts the way a person would', () => { expect(showAmount({ kg: 95 * LB, reps: 8 }, bench, 'lb')).toBe('95 x 8'); expect(showAmount({ reps: 1 }, exOf(lib, 'push-up'), 'lb')).toBe('1 rep'); expect(showAmount({ sec: 75 }, exOf(lib, 'plank'), 'lb')).toBe('1:15'); expect(showLoad(20 * LB, 'lb', exOf(lib, 'hammer-curl'))).toBe('20 lb each'); });
  it('handles dates across daylight saving and new year', () => { expect(addDays('2027-03-13', 2)).toBe('2027-03-15'); expect(diffDays('2027-01-02', '2026-12-30')).toBe(3); expect(weekStart('2027-01-03')).toBe('2026-12-28'); expect(weekday('2026-12-28')).toBe(1); });
});

describe('defects from v1', () => {
  it('1: an unrated session does not count as proof, and a second one does', () => {
    const one = rx([mkSession(7, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: 12 }), { role: 'secondary' })]), mkSession(14, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: 9 }))]), mkSession(21, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: 8 }))])], 'dumbbell-bench-press', {}, acc);
    expect(one).toMatchObject({ action: 'hold', limits: ['unrated'] });
    const two = rx([mkSession(7, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: 12 }))]), mkSession(14, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: 12 }))]), mkSession(21, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: 11 }))])], 'dumbbell-bench-press', {}, acc);
    expect(two.action).toBe('load-up');
  });
  it('1: a v1 effort equal to its target is not read as a rating', () => { const h = (v1: boolean) => [21, 14, 7].map((d, i) => mkSession(d, [mkLog('dumbbell-bench-press', x3({ lb: 40, reps: i === 2 ? 12 : 10, rir: 3, v1 }))])); expect(rx(h(true), 'dumbbell-bench-press', {}, acc).action).toBe('hold'); expect(rx(h(false), 'dumbbell-bench-press', {}, acc).action).toBe('load-up'); });
  it('2: load never rises after reported pain', () => {
    const p = rx([mkSession(4, [mkLog('bench-press', x3({ lb: 95, reps: 8, rir: 4 }), { hurt: 2 })]), mkSession(11, [mkLog('bench-press', x3({ lb: 90, reps: 8, rir: 4 }))])]);
    expect(p).toMatchObject({ action: 'pain-hold', limits: ['pain'] }); expect(lbs(p.sets[0].kg)).toBeLessThan(95); expect(p.sets.every((s) => s.repsMax == null)).toBe(true);
  });
  it('2: a pain-free session at the same or a lower load clears it, a heavier one does not', () => { const hurt = mkSession(10, [mkLog('bench-press', x3({ lb: 95, reps: 6 }), { hurt: 1 })]); expect(painHold([hurt, mkSession(4, [mkLog('bench-press', x3({ lb: 85, reps: 6 }))])], bench)).toBeNull(); expect(painHold([hurt, mkSession(4, [mkLog('bench-press', x3({ lb: 105, reps: 6 }))])], bench)).toMatchObject({ level: 1 }); });
  it('3: an impossible session is kept but teaches nothing and sets no records', () => {
    expect(impossiblePace(20, 1)).toBe(true); expect(impossiblePace(20, 40)).toBe(false);
    const old = [mkSession(14, [mkLog('bench-press', x3({ lb: 90, reps: 6 }))])], s = { ...mkSession(0, [mkLog('bench-press', [...x3({ lb: 200, reps: 8, rir: 4 }), { lb: 200, reps: 8 }])]), status: 'partial' as const }, fin = closeSession(s, 60000, 0);
    expect(fin).toMatchObject({ suspicious: true, minutes: 1 }); expect(records(old, fin, lib, st, 75)).toEqual([]); expect(lbs(rx([...old, { ...fin, day: addDays(T, -2), startedAt: `${addDays(T, -2)}T1` }]).sets[0].kg)).toBeLessThan(120);
  });
  it('4: weekly volume lands near its target, and any exception is explained', () => {
    for (const days of [[1, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 4, 5, 6]]) for (const experience of ['new', 'novice', 'intermediate'] as const) {
      const d = plan({ days, experience, minutes: 60 }), v = volumeOf(d.plan!.templates.flatMap((t) => t.slots.map((s) => ({ ex: exOf(lib, s.exerciseId), sets: s.sets }))));
      for (const m of ['chest', 'lats', 'upper_back', 'quads', 'hamstrings', 'glutes']) { const t = d.plan!.targets[m]; if (Math.abs(v[m] - t) > Math.max(1.5, t * 0.26)) expect(d.plan!.notes.join()).toMatch(new RegExp(m.replace('_', ' '), 'i')); expect(v[m]).toBeLessThanOrEqual(t * 1.6 + 1.5); }
      for (const t of d.plan!.templates) expect(templateMinutes(t, lib)).toBeLessThanOrEqual(70);
    }
  });
  it('5: warm-up steps are worth the effort', () => { expect(warmups(bench, 100 * LB, st, false).map((w) => [lbs(w.kg), w.reps])).toEqual([[45, 8], [75, 3]]); expect(warmups(bench, 50 * LB, st, false)).toEqual([]); expect(warmups(bench, 225 * LB, st, false).length).toBeGreaterThanOrEqual(3); expect(warmups(bench, 135 * LB, st, true)).toHaveLength(1); });
});

describe('progression', () => {
  const steady = [21, 14].map((d) => mkSession(d, [mkLog('bench-press', x3({ lb: 95, reps: 6, rir: 3 }))]));
  it('adds one step after a rated session that met the target', () => { const p = rx([...steady, mkSession(7, [mkLog('bench-press', x3({ lb: 95, reps: 7, rir: 2 }))])]); expect(p.action).toBe('load-up'); expect(lbs(p.sets[0].kg)).toBe(100); });
  it('holds after one short session and eases after two', () => { const short = (d: number) => mkSession(d, [mkLog('bench-press', [{ lb: 95, reps: 5 }, { lb: 95, reps: 4, failed: true }, { lb: 95, reps: 3, failed: true }])]); expect(rx([...steady, short(7)])).toMatchObject({ action: 'hold' }); const two = rx([...steady, short(10), short(7)]); expect(two.action).toBe('ease'); expect(lbs(two.sets[0].kg)).toBe(90); });
  it('keeps the weight after two weeks off, and comes back lighter the longer it lasts', () => { const at = (d: number) => lbs(rx([mkSession(d + 7, [mkLog('bench-press', x3({ lb: 135, reps: 7, rir: 1 }))]), mkSession(d, [mkLog('bench-press', x3({ lb: 135, reps: 7, rir: 1 }))])]).sets[0].kg); expect(at(7)).toBeGreaterThanOrEqual(135); expect(at(15)).toBe(135); expect(at(30)).toBeLessThan(135); expect(at(50)).toBeLessThan(at(30) + 1); expect(at(200)).toBeLessThan(at(50)); });
  it('adds reps when the next dumbbell is too big a jump', () => { const h = [21, 14, 7].map((d) => mkSession(d, [mkLog('lateral-raise', x3({ lb: 10, reps: 15, rir: 1 }), { role: 'accessory', repRange: [10, 15] })])); expect(rx(h, 'lateral-raise', {}, { ...acc, repRange: [10, 15] })).toMatchObject({ action: 'reps-up', limits: ['big-step'] }); });
  it('does not increase on a rough day or in an easy week', () => { const h = [...steady, mkSession(7, [mkLog('bench-press', x3({ lb: 95, reps: 8, rir: 3 }))])]; expect(rx(h, 'bench-press', { rough: true })).toMatchObject({ action: 'hold' }); const d = rx(h, 'bench-press', { deload: true }); expect(d.sets).toHaveLength(2); expect(lbs(d.sets[0].kg)).toBeLessThan(95); });
  it('ignores a mistyped set', () => { const p = rx([...steady, mkSession(7, [mkLog('bench-press', [{ lb: 95, reps: 7, rir: 2 }, { lb: 950, reps: 7, quality: 'suspicious' }, { lb: 95, reps: 7, rir: 2 }])])]); expect(lbs(p.sets[0].kg)).toBeLessThanOrEqual(110); });
  it('never asks for failure where failure is dangerous', () => { for (const id of ['back-squat', 'deadlift', 'bench-press', 'power-clean', 'box-jump']) for (const role of ['main', 'accessory'] as const) expect(targetRir('relentless', exOf(lib, id), role, true)).toBeGreaterThan(0); expect(targetRir('relentless', exOf(lib, 'cable-curl'), 'accessory', true)).toBe(0); });
  it('suggests changing the remaining sets only on clear evidence', () => { const t = { reps: 7, kg: 100 * LB, rir: 2 }; expect(adjustRest(bench, t, { reps: 7, kg: t.kg, rir: 4 }, [5, 8], st, false)).toMatchObject({ dir: 'up' }); expect(adjustRest(bench, t, { reps: 7, kg: t.kg, rir: 4 }, [5, 8], st, true)).toBeNull(); expect(adjustRest(bench, t, { reps: 7, kg: t.kg, rir: null }, [5, 8], st, false)).toBeNull(); expect(adjustRest(bench, t, { reps: 3, kg: t.kg, rir: 0, failed: true }, [5, 8], st, false)).toMatchObject({ dir: 'down' }); });
  it('learns that his ratings run low from what he later proves', () => { const h = Array.from({ length: 8 }, (_, i) => mkSession(60 - i * 7, [mkLog('bench-press', i % 2 ? [{ lb: 100, reps: 12, rir: 0, open: true, target: 7 }] : x3({ lb: 100, reps: 7, rir: 2 }))])); expect(effortBias(h, [bench], 75).bias).toBeGreaterThan(1); const ok = Array.from({ length: 8 }, (_, i) => mkSession(60 - i * 7, [mkLog('bench-press', i % 2 ? [{ lb: 100, reps: 9, rir: 0 }] : x3({ lb: 100, reps: 7, rir: 2 }))])); expect(Math.abs(effortBias(ok, [bench], 75).bias)).toBeLessThan(0.5); });
  it('is not moved far by one freak set, but follows a repeated one', () => { const base = Array.from({ length: 6 }, (_, i) => mkSession(50 - i * 7, [mkLog('bench-press', x3({ lb: 100, reps: 7, rir: 1 }))])), e = estimate(base, bench, 75)!.e1rm, freak = (n: number) => estimate([...base, ...Array.from({ length: n }, (_, i) => mkSession(8 - i, [mkLog('bench-press', [{ lb: 150, reps: 7, rir: 1 }])]))], bench, 75)!.e1rm; expect(freak(1) / e).toBeLessThan(1.09); expect(freak(6) / e).toBeGreaterThan(1.2); });
});

describe('sessions and weeks', () => {
  const now = `${T}T18:00:00.000Z`;
  it('fits the clock and says what it dropped', () => { const d = plan(); for (const minutes of [10, 20, 30, 45]) { const b = buildSession(d, lib, T, d.plan!.templates[0].id, now, { minutes }); expect(b.minutes).toBeLessThanOrEqual(Math.max(15, minutes * 1.12)); if (minutes < 40) expect(b.dropped.length).toBeGreaterThan(0); expect(b.session.exercises[0].role).toBe('main'); } });
  it('gives one exercise when that is all he wants', () => { const d = plan(); expect(buildSession(d, lib, T, d.plan!.templates[0].id, now, { only: 'first' }).session.exercises).toHaveLength(1); });
  it('adapts to the place without a rebuild', () => { const d = plan(); for (const p of d.profile.places) { const b = buildSession(d, lib, T, d.plan!.templates[1].id, now, { placeId: p.id }); expect(b.session.exercises.length).toBeGreaterThan(1); for (const e of b.session.exercises) { const ex = exOf(lib, e.exerciseId); for (const q of ex.equipment) if (q !== 'mat') expect(p.equipment).toContain(q); if (p.quiet) expect(ex.stresses).not.toContain('impact'); } } });
  it('keeps impact away from a bad ankle', () => { const d = plan({ style: 'athletic' }); d.injuries = [{ id: 'a', region: 'ankle', side: 'left', startedOn: '2026-05-28', status: 'active', checks: [] }]; for (const t of d.plan!.templates) for (const e of buildSession(d, lib, T, t.id, now).session.exercises) expect(exOf(lib, e.exerciseId).stresses).not.toContain('impact'); });
  it('stops everything for warning signs and fever', () => { const d = plan(); d.checkins = [{ id: 'c', day: T, at: now, feel: 'good', warning: true }]; expect(trainingStop(d, T)).toBe('warning'); d.checkins = [{ id: 'c', day: T, at: now, feel: 'good', ill: 'fever' }]; expect(trainingStop(d, T)).toBe('fever'); d.checkins = [{ id: 'c', day: T, at: now, feel: 'rough' }]; expect(trainingStop(d, T)).toBeNull(); });
  it('gives different swaps for different reasons', () => { const d = plan(), s = { ...mkSession(0, [mkLog('bench-press', [])]), placeId: 'gym' }, ids = (r: 'taken' | 'hurts') => swapOptions(d, lib, s.exercises[0], r, s, T, 'shoulder').map((o) => o.ex); expect(ids('taken').length).toBeGreaterThan(2); expect(ids('taken')[0].equipment).not.toContain('rack'); for (const e of ids('hurts')) expect(e.stresses).not.toContain('overhead'); });
  it('repairs a missed day once, without two hard leg days in a row', () => {
    const d = plan({ days: [1, 2, 4, 5] }); const wed = '2027-03-03'; d.sessions = [mkSession(0, [mkLog('bench-press', x3({ lb: 95, reps: 6 }))], { templateId: d.plan!.week[1] })];
    const r = repairWeek(d, lib, wed)!; expect(r).toMatchObject({ missed: '2027-03-02' }); if (r.to) { const near = [-1, 1].map((k) => plannedFor({ plan: { ...d.plan!, moves: r.moves }, away: [] }, addDays(r.to!, k))); for (const t of near) expect(t?.slots.some((q) => q.role === 'main' && ['squat', 'hinge'].includes(exOf(lib, q.exerciseId).pattern)) ?? false).toBe(false); }
    d.events.push({ id: 'e', at: '', day: wed, type: 'repair', ref: '2027-03-02' }); expect(repairWeek(d, lib, wed)).toBeNull();
  });
  it('calls for an easy week only when two signals agree', () => { const rough = [1, 3, 5].map((n) => ({ id: `c${n}`, day: addDays(T, -n), at: '', feel: 'rough' as const })), d = world([1, 3, 5].map((n) => mkSession(n, [mkLog('bench-press', x3({ lb: 95, reps: 6 }))], { effort: 9 }))); expect(deloadSignals(d, T)).toHaveLength(1); d.checkins = rough; expect(deloadSignals(d, T)).toHaveLength(2); });
  it('asks about entries that look mistyped', () => { expect(oddEntry({ kg: 1000 * LB, reps: 5 }, bench, null)).toBe('load'); expect(oddEntry({ kg: 100 * LB, reps: 8 }, bench, 95 * LB)).toBeNull(); expect(oddEntry({ kg: 950 * LB, reps: 8 }, bench, 95 * LB)).toBe('load'); expect(oddEntry({ reps: 400 }, exOf(lib, 'push-up'), null)).toBe('reps'); });
});

describe('properties', () => {
  const ids = ['bench-press', 'back-squat', 'lat-pulldown', 'dumbbell-row', 'cable-curl', 'assisted-pull-up', 'leg-press', 'pull-up', 'push-up', 'plank', 'farmer-carry', 'weighted-pull-up', 'goblet-squat'];
  const setArb = fc.record({ lb: fc.integer({ min: 0, max: 80 }).map((n) => n * 5), reps: fc.integer({ min: 0, max: 30 }), rir: fc.option(fc.integer({ min: 0, max: 5 })), failed: fc.boolean() });
  const hist = fc.array(fc.record({ gap: fc.integer({ min: 1, max: 40 }), sets: fc.array(setArb, { minLength: 1, maxLength: 5 }), hurt: fc.option(fc.constantFrom(1, 2, 3), { freq: 6 }) }), { maxLength: 7 });
  const build = (id: string, h: { gap: number; sets: S[]; hurt: number | null }[]) => { let ago = 0; return h.map((x) => { ago += x.gap; return mkSession(ago, [mkLog(id, x.sets, x.hurt ? { hurt: x.hurt as 1 } : {})]); }); };
  it('always prescribes something real and loadable, and never changes its input', () => {
    fc.assert(fc.property(fc.constantFrom(...ids), hist, fc.boolean(), fc.boolean(), fc.constantFrom('steady', 'push', 'relentless'), (id, h, deload, rough, push) => {
      const d = world(build(id, h)); d.profile.push = push as 'push'; const before = JSON.stringify(d), ex = exOf(lib, id), c = ctxOf(d, { deload, rough }), p = prescribe(ex, slot, c);
      expect(JSON.stringify(d)).toBe(before); expect(prescribe(ex, slot, c)).toEqual(p); expect(p.sets.length).toBeGreaterThan(0); expect(p.reason.length).toBeGreaterThan(5);
      for (const s of p.sets) { for (const v of [s.kg, s.reps, s.sec]) if (v != null) expect(Number.isFinite(v) && v >= 0).toBe(true); if (s.kg != null) expect(roundLoad(s.kg, ex, d.settings)).toBeCloseTo(s.kg, 6); if (s.reps != null) expect(s.reps).toBeGreaterThanOrEqual(1); }
    }), { numRuns: 400 });
  });
  it('unresolved pain never comes with more load or an open set', () => {
    fc.assert(fc.property(fc.constantFrom('bench-press', 'back-squat', 'lat-pulldown', 'dumbbell-row', 'cable-curl'), hist, (id, h) => { const d = world(build(id, h)), ex = exOf(lib, id), hold = painHold(d.sessions, ex); fc.pre(!!hold); const p = prescribe(ex, slot, ctxOf(d)); expect(p.action).toBe('pain-hold'); expect(p.sets[0].kg!).toBeLessThanOrEqual(Math.max(hold!.kg, grid(ex, d.settings).min) + 1e-6); expect(p.sets.some((s) => s.repsMax)).toBe(false); }), { numRuns: 300 });
  });
  it('doing better never earns less than doing worse', () => {
    fc.assert(fc.property(fc.constantFrom('bench-press', 'dumbbell-row', 'cable-curl', 'leg-press'), fc.integer({ min: 8, max: 40 }), fc.integer({ min: 3, max: 14 }), fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 4 }), (id, n, reps, rir, more) => {
      const kg = lbs(roundLoad(n * 5 * LB, exOf(lib, id), st)), base = [21, 14].map((g) => mkSession(g, [mkLog(id, x3({ lb: kg, reps: 7, rir: 2 }))])), go = (r: number) => rx([...base, mkSession(7, [mkLog(id, x3({ lb: kg, reps: r, rir }))])], id).sets[0].kg!;
      expect(go(reps + more)).toBeGreaterThanOrEqual(go(reps) - 1e-6);
    }), { numRuns: 300 });
  });
});
describe('the bar during a workout', () => {
  const lb = [45, 35, 25, 10, 5, 2.5];
  it('adds to what is on the bar instead of rebuilding it', () => { expect(loadBar([10, 10, 2.5], 45, 115, lb)).toMatchObject({ off: [], on: [10, 2.5] }); expect(loadBar([45], 45, 185, lb)).toMatchObject({ off: [], on: [25] }); });
  it('takes plates off when the weight drops, and always ends at the asked load', () => {
    expect(loadBar([45, 10], 45, 135, lb)).toMatchObject({ off: [10], on: [] });
    fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 80 }), { minLength: 1, maxLength: 8 }), (xs) => { let on: number[] = []; for (const x of xs) { const kg = 45 + x * 5, r = loadBar(on, 45, kg, lb)!; on = r.now; expect(45 + 2 * on.reduce((a, b) => a + b, 0)).toBeCloseTo(kg); } }));
  });
});
describe('exercises he wants to keep', () => {
  const d = world([]), make = (o: { locks?: string[]; prefer?: string[]; days?: number[] }) => makePlan({ profile: { ...d.profile, days: o.days ?? [1, 2, 4, 5], locks: o.locks ?? [] }, lib, settings: d.settings, injuries: [], sessions: [], today: T, id: 'k', prefer: o.prefer }), ids = (p: ReturnType<typeof make>) => p.templates.flatMap((t) => t.slots.map((s) => s.exerciseId));
  it('a commitment beats a habit, and nothing appears twice in one day', () => {
    for (const days of [[1, 4], [1, 3, 5], [1, 2, 4, 5], [1, 2, 3, 5, 6]]) { const p = make({ days, locks: ['pull-up'], prefer: ['lat-pulldown', 'neutral-grip-pulldown', 'goblet-squat', 'back-squat', 'bench-press', 'trap-bar-deadlift'] }); expect(ids(p)).toContain('pull-up'); expect(ids(p)).toContain('bench-press'); for (const t of p.templates) expect(new Set(t.slots.map((s) => s.exerciseId)).size).toBe(t.slots.length); }
  });
});
describe('a new plan asks for more sets than he is used to', () => {
  const five = { ...slot, sets: 5 }, past = (hurt?: 1) => [mkSession(4, [mkLog('bench-press', x3({ lb: 95, reps: 8, rir: 2 }), hurt ? { hurt } : {})])];
  it('goes up one set at a time, and stays at three after pain', () => { expect(rx([], 'bench-press', {}, five).sets).toHaveLength(5); expect(rx(past(), 'bench-press', {}, five).sets).toHaveLength(4); const p = rx(past(1), 'bench-press', {}, five); expect(p.sets).toHaveLength(3); expect(p.reason).not.toContain('2027-'); });
});
describe('a tested best', () => {
  it('sets the first pull-up session', () => { const d = world([]); d.marks = [{ id: 'm', markId: 'max-pullups', value: 7, day: '2027-02-10', at: '2027-02-10T10:00:00.000Z' } as never]; const p = prescribe(exOf(lib, 'pull-up'), { role: 'main', sets: 3, repRange: [3, 8], restSec: 120 }, ctxOf(d)); expect(p.sets[0].reps).toBe(5); expect(p.reason).toContain('7'); });
});
describe('open sets', () => {
  it('never ask for more than twenty reps', () => { for (const id of ['back-squat', 'bench-press', 'lat-pulldown', 'dumbbell-curl']) for (const hi of [5, 8, 12, 15]) for (const s of rx([], id, {}, { role: 'main', sets: 3, repRange: [hi - 3, hi], restSec: 120 }).sets) if (s.open) expect(s.repsMax).toBeLessThanOrEqual(20); });
});
describe('short on time', () => {
  it('uses the minutes he has instead of leaving a hole', () => { const d = plan({ days: [1, 2, 4, 5], minutes: 75, style: 'muscle' }); for (const minutes of [20, 30, 45]) for (const t of d.plan!.templates) { const b = buildSession(d, lib, T, t.id, `${T}T17:00:00.000Z`, { minutes }); expect(b.minutes).toBeGreaterThan(minutes * 0.6); expect(b.minutes).toBeLessThanOrEqual(minutes * 1.1 + 1); } });
});
