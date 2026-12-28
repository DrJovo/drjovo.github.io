import type { AppData, Exercise, ExerciseLog, Role, SetLog } from '../domain/types';
import { hash, rng, sum } from '../domain/util';
import { isTimed, usesLoad } from '../domain/units';
import { allowed, available, exOf, hurtBy, type Lib } from './lib';
import { candidates, NAMES, slotMinutes, type PickCtx } from './planner';
import { prescribe, warmups } from './progress';
import { drills, pace, rxCtx, toLog, type Built } from './session';

/** One-off sessions: pick a time, a place and a focus, get something complete. The same seed always gives the same session. */
export type Format = 'straight' | 'circuit' | 'ladder' | 'minute' | 'flow' | 'steady' | 'intervals';
export const FORMATS: Record<Format, { name: string; how: string }> = {
  straight: { name: 'Straight sets', how: 'One lift at a time, with real rest.' },
  circuit: { name: 'Circuit', how: 'One set of each in a row, short breaks, then around again.' },
  ladder: { name: 'Ladder', how: 'Reps climb each set, then come back down.' },
  minute: { name: 'Every minute', how: 'A set starts every minute. What is left of the minute is your rest.' },
  flow: { name: 'Easy flow', how: 'Slow mobility work, no counting.' },
  steady: { name: 'Steady cardio', how: 'A pace you could talk at.' },
  intervals: { name: 'Intervals', how: 'Hard, easy, repeat.' },
};
interface FocusDef { name: string; slots: { patterns: string[]; muscles?: string[] }[] }
const s = (p: string, muscles?: string) => ({ patterns: p.split(' '), ...(muscles ? { muscles: muscles.split(' ') } : {}) });
export const FOCUS: Record<string, FocusDef> = {
  full: { name: 'Whole body', slots: [s('squat lunge'), s('horizontal_push vertical_push'), s('vertical_pull horizontal_pull'), s('hinge hip_extension'), s('core_anti_extension core_flexion core_lateral'), s('carry balance')] },
  push: { name: 'Push', slots: [s('horizontal_push'), s('vertical_push'), s('horizontal_push'), s('shoulder_isolation'), s('elbow_extension horizontal_push')] },
  pull: { name: 'Pull', slots: [s('vertical_pull'), s('horizontal_pull'), s('vertical_pull horizontal_pull'), s('elbow_flexion'), s('grip shoulder_isolation')] },
  legs: { name: 'Legs', slots: [s('squat'), s('hinge hip_extension'), s('lunge'), s('knee_flexion knee_extension hip_extension'), s('calf_raise')] },
  core: { name: 'Core', slots: [s('core_anti_extension'), s('core_flexion'), s('core_lateral'), s('core_anti_rotation rotation')] },
  jumps: { name: 'Jumps and power', slots: [s('jump'), s('throw jump olympic'), s('jump sprint'), s('lunge'), s('calf_raise')] },
  mobility: { name: 'Mobility', slots: [] }, cardio: { name: 'Cardio', slots: [] },
};
/** A muscle name works as a focus too, so the coach can point at a gap. */
export function focusOf(id: string): FocusDef & { id: string } {
  if (FOCUS[id]) return { id, ...FOCUS[id] }; const by: Record<string, string> = { chest: 'horizontal_push', lats: 'vertical_pull horizontal_pull', upper_back: 'horizontal_pull', quads: 'squat lunge knee_extension', hamstrings: 'hinge knee_flexion hip_extension', glutes: 'hip_extension hinge lunge', front_delts: 'vertical_push', side_delts: 'shoulder_isolation vertical_push', rear_delts: 'shoulder_isolation horizontal_pull', biceps: 'elbow_flexion vertical_pull', triceps: 'elbow_extension horizontal_push', calves: 'calf_raise', abs: 'core_flexion core_anti_extension', obliques: 'core_lateral rotation core_anti_rotation' };
  const p = by[id]; return p ? { id, name: NAMES[id] ?? id, slots: [s(p, id), s(p, id), s(p, id)] } : { id: 'full', ...FOCUS.full };
}
export interface MixOpts { focus: string; minutes: number; placeId: string; format?: Format; seed: number }
const LADDER = [1, 2, 3, 4, 3, 2, 1];
export function buildMix(d: AppData, lib: Lib, today: string, now: string, o: MixOpts): Built & { format: Format } {
  const f = focusOf(o.focus), p = d.profile, place = p.places.find((x) => x.id === o.placeId) ?? p.places[0], injuries = d.injuries.filter((i) => i.status === 'active'), seed = `${today}:${o.seed}:${f.id}:${place.id}`, r = rng(hash(seed));
  const ok = (e: Exercise) => available(e, place) && allowed(e, p, injuries) && !(place.quiet && e.stresses.includes('impact')), pool = (test: (e: Exercise) => boolean) => [...lib.values()].filter((e) => test(e) && ok(e)).map((e) => ({ e, k: hash(`${seed}:${e.id}`) })).sort((a, b) => a.k - b.k).map((x) => x.e);
  const sessionOf = (name: string, format: Format, exercises: ExerciseLog[], minutes: number, warm: string[] = []): Built & { format: Format } => ({ session: { id: `s:${now}`, day: today, name, kind: 'quick', status: 'partial', startedAt: now, placeId: place.id, exercises, format }, minutes, dropped: [], notes: [], drills: warm, format });
  const simple = (e: Exercise, n: number, sets: number, sec: number, rest: number, role: Role, minutes?: number): ExerciseLog => ({ id: `${now}:${n}`, exerciseId: e.id, role, restSec: rest, sets: Array.from({ length: sets }, (_, i): SetLog => ({ id: `${now}:${n}:${i}`, kind: 'work', target: minutes ? { minutes } : { sec }, done: false, rir: null, quality: 'normal' })) });
  if (f.id === 'mobility') { const n = Math.max(4, Math.min(14, Math.round(o.minutes * 1.05))), xs = pool((e) => ['mobility', 'flexibility'].includes(e.modality) && isTimed(e)), pick: Exercise[] = []; for (const e of xs) if (pick.length < n && pick.filter((q) => q.primary[0] === e.primary[0]).length < 2) pick.push(e); return sessionOf('Mobility', 'flow', pick.map((e, i) => simple(e, i, 1, 45, 8, 'mobility')), Math.round(pick.length * 0.95)); }
  if (f.id === 'cardio') { const hard = o.format === 'intervals' || (o.format == null && r() < 0.35), xs = pool((e) => e.modality === 'cardio' && (hard ? e.measurement === 'intervals' : e.measurement === 'cardio')), any = xs[0] ?? pool((e) => e.modality === 'cardio' && !['burpee', 'swimming', 'bouldering'].includes(e.id))[0] ?? lib.get('jumping-jack') ?? pool((e) => e.modality === 'cardio')[0]; if (any) return any.measurement === 'intervals' ? sessionOf('Intervals', 'intervals', [simple(any, 0, Math.max(3, Math.round((o.minutes - 6) / 2.5)), 60, 90, 'conditioning')], o.minutes) : sessionOf(any.name, 'steady', [simple(any, 0, 1, 0, 0, 'conditioning', Math.max(5, o.minutes))], o.minutes); }
  const pick: PickCtx = { lib, profile: p, injuries, place, sessions: d.sessions, today, seed, used: new Map(), block: 1 }, exs: Exercise[] = [];
  for (const [i, slot] of (f.slots.length ? f.slots : FOCUS.full.slots).entries()) { const c = candidates({ role: i < 2 ? 'secondary' : 'accessory', ...slot }, pick).filter((x) => !exs.some((e) => e.family === x.ex.family) && ok(x.ex)).slice(0, 5); if (!c.length) continue; const e = c[Math.floor(r() ** 1.6 * c.length)].ex; exs.push(e); pick.used.set(e.id, 1); }
  if (!exs.length) return { ...sessionOf(f.name, 'straight', [], 0), notes: ['Nothing in the library fits this place and your limits. Try another place or focus.'] };
  if ((o.format === 'ladder' || o.format === 'minute') && !exs.some((e) => !isTimed(e) && e.loading === 'bodyweight')) { const c = candidates({ role: 'accessory', patterns: f.slots.flatMap((x) => x.patterns) }, pick).find((x) => x.ex.loading === 'bodyweight' && !isTimed(x.ex) && x.ex.fatigue.systemic <= 3 && ok(x.ex)); if (c) exs.unshift(c.ex); }
  const light = exs.filter((e) => !usesLoad(e) || e.fatigue.systemic <= 3), reps = exs.find((e) => !isTimed(e) && e.loading === 'bodyweight' && e.fatigue.systemic <= 3 && !hurtAny(e, injuries)), auto: Format[] = o.minutes <= 25 ? ['circuit', 'circuit', ...(reps ? (['ladder', 'minute'] as Format[]) : []), 'straight'] : ['straight', 'straight', 'circuit'];
  let format = o.format ?? auto[Math.floor(r() * auto.length)]; if ((format === 'ladder' || format === 'minute') && !reps) format = 'circuit'; if (format === 'circuit' && light.length < 3) format = 'straight';
  const ctx = rxCtx(d, lib, today), k = pace(d.sessions), log = (e: Exercise, i: number, sets: number, rest: number, range: [number, number], role: Role, warm: boolean) => { const slot = { role, sets, repRange: usesLoad(e) || isTimed(e) ? range : e.repRange ?? [6, 15] as [number, number], restSec: rest }, rx = prescribe(e, slot, ctx); return toLog(e, slot, rx, `${now}:${i}`, warm ? warmups(e, rx.sets[0]?.kg ?? 0, d.settings, false) : []); };
  if (format === 'circuit') { const xs = light.slice(0, o.minutes <= 12 ? 3 : 4), per = sum(xs.map((e) => (e.laterality === 'unilateral' ? 70 : 42) + 15)) / 60 + 1, rounds = Math.max(2, Math.min(6, Math.round((o.minutes - 3) / per))); return sessionOf(`${f.name} circuit`, format, xs.map((e, i) => ({ ...log(e, i, rounds, 60, [8, 12], 'accessory', false), group: 'c' })), Math.round(rounds * per + 3)); }
  if (format === 'ladder' || format === 'minute') { const mates = [reps!, ...light.filter((e) => e !== reps && !isTimed(e)).slice(0, 1)], sets = format === 'ladder' ? 7 : Math.max(6, Math.min(14, Math.floor((o.minutes - 3) / mates.length)));
    return sessionOf(format === 'ladder' ? `${reps!.name} ladder` : `${f.name}, every minute`, format, mates.map((e, i) => { const l = log(e, i, sets, format === 'ladder' ? 40 : 60, [6, 10], 'accessory', false), base = l.sets.find((x) => x.kind === 'work')?.target.reps ?? 8; l.sets.forEach((x, j) => { x.target = { ...x.target, reps: Math.max(1, Math.round(format === 'ladder' ? base * 0.22 * LADDER[j % 7] : base * 0.55)) }; delete x.target.repsMax; delete x.target.open; }); delete l.repRange; if (format === 'minute') l.every = 60; return l; }), format === 'ladder' ? Math.round(mates.length * 8) : 3 + sets * mates.length); }
  const rows: ExerciseLog[] = []; let used = 4; for (const [i, e] of exs.entries()) { const sets = o.minutes < 25 ? 2 : 3, m = k * slotMinutes(sets, i < 2 ? 100 : 70, i < 1 ? 'main' : 'accessory', e); if (rows.length && used + m > o.minutes * 1.08) continue; used += m; rows.push(log(e, i, sets, i < 2 ? 100 : 70, i < 2 ? [6, 10] : [8, 14], i < 2 ? 'secondary' : 'accessory', i < 2)); }
  return sessionOf(f.name, 'straight', rows, Math.round(used), o.minutes >= 25 ? drills(lib, rows.map((x) => exOf(lib, x.exerciseId)), place, p.cannot.map((c) => c.ref)) : []);
}
const hurtAny = (e: Exercise, inj: AppData['injuries']) => inj.some((i) => hurtBy(e, i.region));
