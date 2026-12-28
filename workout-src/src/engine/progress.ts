import type { Exercise, Prescription, Profile, PushLevel, Role, Session, SetTarget, Settings } from '../domain/types';
import { addDays, clamp, diffDays, median } from '../domain/util';
import { grid, isTimed, roundLoad, showLoad, usesLoad } from '../domain/units';
import { exposures, usable, type Exposure, type Lib } from './lib';
import { estimate, feltKg, loadFor, oneRm, repsAt, unfelt, type Estimate } from './strength';

export interface RxCtx {
  today: string; sessions: Session[]; lib: Lib; settings: Settings; profile: Pick<Profile, 'kg' | 'push' | 'experience'>;
  bias?: number; deload?: boolean; rough?: boolean; /** Mean recent forecast error for an exercise, in reps. */ drift?: (id: string) => number;
}
export interface RxSlot { role: Role; sets: number; repRange: [number, number]; restSec: number }

const RISKY = ['squat', 'hinge', 'olympic', 'jump', 'horizontal_push', 'vertical_push', 'lunge'];
/** Movements where a last set may reach failure: nothing can pin him and form breaks down gently. */
export const failSafe = (ex: Exercise) => ['machine', 'cable', 'band'].includes(ex.loading) || (['dumbbell_pair', 'dumbbell_single'].includes(ex.loading) && !RISKY.includes(ex.pattern)) || (ex.pattern === 'horizontal_push' && ex.loading === 'bodyweight');
/** Reps left in reserve to aim for. Relentless reaches zero only on the last set of a fail-safe accessory. */
export function targetRir(push: PushLevel, ex: Exercise, role: Role, last: boolean): number {
  if (['olympic', 'jump', 'sprint', 'throw', 'balance'].includes(ex.pattern) || role === 'rehab' || role === 'skill') return 3;
  const base = push === 'steady' ? 3 : 2, safe = failSafe(ex) && role !== 'main';
  if (!last) return base;
  return push === 'steady' ? 2 : push === 'push' ? 1 : safe ? 0 : 1;
}

/** A pain report stands until a later pain-free session at the same or a lower load. */
export function painHold(sessions: Session[], ex: Exercise): { day: string; kg: number; level: number } | null {
  const xs = exposures(sessions, ex.id).filter((x) => !x.session.suspicious || x.log.pain); let hold: { day: string; kg: number; level: number } | null = null;
  for (const x of xs) {
    const kg = Math.max(...x.sets.map((s) => s.kg ?? 0));
    if (x.log.pain) hold = { day: x.day, kg: hold ? Math.min(hold.kg, kg) : kg, level: x.log.pain.level };
    else if (hold && (ex.loading === 'assisted' ? kg >= hold.kg : kg <= hold.kg + 1e-6)) hold = null;
  }
  return hold;
}
const typical = (x: Exposure) => median(x.sets.map((s) => s.kg ?? 0));
/** Lowest honest rating of the session. Defaults carried over from v1 do not count as a rating. */
const effortLeft = (x: Exposure): number | null => { const r = x.sets.filter((s) => s.rir != null && s.rirSource !== 'v1-maybe-default').map((s) => s.rir!); return x.sets.some((s) => s.failed) ? 0 : r.length ? Math.min(...r) : null; };

/** Conservative first loads as a share of body weight, for a lifter with no history. Engineering choice. */
const START: Record<string, number> = { bench: 0.55, squat: 0.75, deadlift: 0.95, ohp: 0.36, row: 0.55, pullup: 0.6, clean: 0.45 };
const SCALE = { new: 0.7, novice: 1, intermediate: 1.4, advanced: 1.8 };
export function seedEstimate(ctx: RxCtx, ex: Exercise): { est: Estimate; from: string | null } | null {
  const ref = ex.strengthRef, body = ctx.profile.kg ?? 72; if (!ref) return null;
  let best: { est: Estimate; from: string } | null = null;
  for (const o of ctx.lib.values()) {
    if (o.id === ex.id || o.strengthRef?.family !== ref.family) continue;
    const e = estimate(ctx.sessions, o, body, ctx.bias, ctx.today);
    if (e && (!best || e.day > best.est.day)) best = { est: { ...e, e1rm: (e.e1rm / o.strengthRef.ratio) * ref.ratio, sd: Math.hypot(e.sd, 0.15) }, from: o.name };
  }
  if (best) return best;
  const share = START[ref.family]; return share ? { est: { e1rm: body * share * SCALE[ctx.profile.experience] * ref.ratio, sd: 0.25, n: 0, day: ctx.today }, from: null } : null;
}

export function prescribe(ex: Exercise, slot: RxSlot, ctx: RxCtx): Prescription {
  if (isTimed(ex)) return timed(ex, slot, ctx);
  if (['cardio', 'sprint'].includes(ex.measurement)) return plain(ex, slot, { ...(ex.measurement === 'sprint' ? { reps: 1, meters: 30 } : { minutes: 20 }) });
  if (ex.measurement === 'distance_load') return loaded(ex, slot, ctx, true);
  return usesLoad(ex) ? loaded(ex, slot, ctx, false) : bodyweight(ex, slot, ctx);
}
const plain = (_ex: Exercise, slot: RxSlot, t: SetTarget): Prescription => ({ action: 'hold', reason: 'Steady work, no load to adjust.', limits: [], evidence: [], sets: Array.from({ length: slot.sets }, () => ({ ...t })) });
const cutFor = (gap: number) => (gap < 21 ? 0.05 : gap < 42 ? 0.1 : gap < 90 ? 0.2 : 0.3);
const COMEBACK_DAYS = 12;

function loaded(ex: Exercise, slot: RxSlot, ctx: RxCtx, carry: boolean): Prescription {
  const { settings: st, today } = ctx, body = ctx.profile.kg ?? 72, [lo, hi] = carry ? [1, 1] : slot.repRange, u = st.units, help = ex.loading === 'assisted';
  const all = usable(exposures(ctx.sessions, ex.id)), xs = all.filter((x) => !x.session.deload), L = xs.at(-1), step = grid(ex, st).step, limits: string[] = [];
  const say = (kg: number) => showLoad(kg, u, ex), hold = painHold(ctx.sessions, ex), pushing = ctx.profile.push, tr = targetRir(pushing, ex, slot.role, false);
  const est = estimate(ctx.sessions, ex, body, ctx.bias, today) ?? undefined;
  const make = (action: Prescription['action'], kg: number, reps: number, reason: string): Prescription => {
    kg = roundLoad(Math.max(0, kg), ex, st, help ? 'up' : 'near'); const n = action === 'deload' ? Math.max(1, Math.round(slot.sets * 0.6)) : slot.sets, r = clamp(Math.round(reps), 1, 30);
    const open = !carry && slot.role === 'main' && pushing !== 'steady' && !['pain-hold', 'deload', 'start', 'comeback'].includes(action) && !ctx.rough && !['olympic', 'jump'].includes(ex.pattern);
    const sets = Array.from({ length: n }, (_, i): SetTarget => { const last = i === n - 1, rir = action === 'pain-hold' || action === 'deload' || action === 'start' ? 4 : targetRir(pushing, ex, slot.role, last); return carry ? { meters: 30, kg, rir } : { reps: r, ...(open && last ? { repsMax: 30 } : {}), kg, rir }; });
    const out: Prescription = { action, reason, limits, evidence: L ? [L.session.id] : [], sets };
    if (open && est && est.n >= 2) {
      const raw = repsAt(est.e1rm, feltKg(ex, kg, body)) - 1 - 0.45 * (n - 1) + (ctx.drift?.(ex.id) ?? 0), prev = L?.sets.at(-1)?.reps ?? r;
      out.forecast = { reps: Math.round(clamp(raw, 1, 30)), sd: Math.max(1, est.sd * 30 + 0.6), naive: prev };
    }
    return out;
  };
  if (!L) {
    const s = seedEstimate(ctx, ex), felt = s ? loadFor(s.est.e1rm * (1 - Math.min(0.2, s.est.sd)), Math.min(hi, lo + 3) + 3) : 0;
    const kg = s ? unfelt(ex, felt, body) : grid(ex, st).min + (ex.loading === 'barbell' ? 0 : step);
    const first = roundLoad(kg, ex, st, help ? 'up' : 'down');
    return make('start', all.length ? typical(all.at(-1)!) : first, Math.min(hi, lo + 2), s?.from ? `First time here. Started from your ${s.from.toLowerCase()}, on the light side.` : 'First time here, so it starts light. Today sets the real number.');
  }
  const kg0 = typical(L), reps = L.sets.map((s) => (carry ? 1 : s.reps ?? 0)), low = Math.min(...reps), left = effortLeft(L), P = xs.at(-2);
  const gap = diffDays(today, all.at(-1)!.day), dir = help ? -1 : 1, lighter = (share: number) => roundLoad(help ? kg0 + body * share : kg0 * (1 - share), ex, st, help ? 'up' : 'down');
  if (hold) {
    limits.push('pain');
    const base = help ? Math.max(kg0, hold.kg) : Math.min(kg0, hold.kg), kg = roundLoad(help ? base + body * 0.1 : base * (hold.level >= 2 ? 0.8 : 0.9), ex, st, help ? 'up' : 'down');
    return make('pain-hold', kg, Math.min(hi, Math.max(lo, low)), `You reported pain here on ${hold.day}. It stays light until one pain-free session.`);
  }
  if (ctx.deload) return make('deload', help ? kg0 : roundLoad(kg0 * 0.9, ex, st, 'down'), Math.max(lo, Math.min(hi, low)), 'Easy week. Fewer sets and a little less weight.');
  if (gap >= COMEBACK_DAYS) { limits.push('gap'); return make('comeback', lighter(cutFor(gap)), clamp(low, lo, hi), `${gap} days since the last one, so about ${Math.round(cutFor(gap) * 100)}% off. It comes back fast.`); }

  // Main barbell lifts for a newer lifter move up from the middle of the range. Everything else fills the range first.
  const linear = slot.role === 'main' && ex.loading === 'barbell' && (ctx.profile.experience === 'new' || ctx.profile.experience === 'novice');
  const top = linear ? Math.min(hi, lo + 2) : hi, full = L.sets.length >= Math.min(2, slot.sets);
  const next = roundLoad(kg0 + dir * step, ex, st), after = (kg: number) => (est ? repsAt(est.e1rm * Math.exp(-0.25 * est.sd), feltKg(ex, kg, body)) : repsAt(oneRm(feltKg(ex, kg0, body), low + (left ?? 1)), feltKg(ex, kg, body)));
  const atTop = low >= top, before = P && Math.abs(typical(P) - kg0) < 1e-6 && Math.min(...P.sets.map((s) => s.reps ?? 0)) >= top - 1 && !P.sets.some((s) => s.failed);
  const short = low < lo || (L.sets.some((s) => s.failed) && low < lo + 1);
  const shortBefore = P && Math.abs(typical(P) - kg0) < 1e-6 && Math.min(...P.sets.map((s) => (carry ? 1 : s.reps ?? 0))) < lo;
  if (short) {
    if (shortBefore) return make('ease', help ? lighter(0.05) : Math.min(lighter(0.05), kg0 - step), Math.min(hi, lo + 1), `Two sessions short at ${say(kg0)}. A small step back, then up again.`);
    return make('hold', kg0, Math.max(lo, low), `Short of ${lo} last time. One session says little, so ${say(kg0)} again.`);
  }
  if (ctx.rough) { limits.push('rough'); return make('hold', kg0, clamp(low, lo, Math.max(hi, low)), `Same as last time. No increases on a rough day.`); }
  const easy = L.sets.filter((s) => s.rir != null && s.rirSource === 'rated' && s.rir >= tr + 2 && (s.reps ?? 0) >= lo);
  if (full && easy.length >= 2 && est) {
    const want = unfelt(ex, loadFor(est.e1rm * Math.exp(-est.sd), Math.min(top, lo + 2) + tr), body), cap = help ? Math.max(kg0 - 2 * step, 0) : Math.max(kg0 + step, Math.min(kg0 + 2 * step, kg0 * 1.1));
    const kg = help ? Math.max(cap, Math.min(next, roundLoad(want, ex, st, 'up'))) : Math.min(cap, Math.max(next, roundLoad(want, ex, st, 'down')));
    if (Math.abs(kg - kg0) > 1e-6 && after(kg) >= lo - 0.5) { if (!help && kg >= cap - 1e-6) limits.push('jump-cap'); return make('load-up', kg, clamp(after(kg) - tr, lo, hi), `Every set had ${Math.min(...easy.map((s) => s.rir!))} or more left, so ${say(kg)} today.`); }
  }
  if (carry && full && (left == null ? !!P : left >= 1)) return make('load-up', next, 1, `Last carry was solid, so ${say(next)}.`);
  if (atTop && full) {
    const earned = left == null ? !!before : left >= Math.max(0, tr - 1), maxed = help && kg0 <= 0;
    if (!earned) { limits.push(left == null ? 'unrated' : 'effort'); return make('hold', kg0, clamp(low, lo, Math.max(hi, low)), left == null ? `Reps are there. One more like it, or an effort rating, and ${say(next)} is next.` : `Reps are there but it was close to the limit. Own ${say(kg0)} once more.`); }
    if (!maxed && after(next) - Math.max(0, tr - 1) >= lo - 0.5) return make('load-up', next, clamp(after(next) - tr, lo, hi), `${low}${reps.some((r) => r !== low) ? ' or more' : ''} on every set at ${say(kg0)}, so ${say(next)} today.`);
    limits.push('big-step');
    return make('reps-up', kg0, Math.min(low + 1, hi + 8), `The next weight is a big jump, so one more rep at ${say(kg0)} first.`);
  }
  return make('reps-up', kg0, Math.min(Math.max(lo, Math.floor(reps.reduce((a, b) => a + b, 0) / reps.length) + 1), Math.max(top, low)), `${say(kg0)} again, one more rep than last time.`);
}

function harder(ex: Exercise, ctx: RxCtx): Exercise | undefined { const cap = { new: 2, novice: 3, intermediate: 4, advanced: 5 }[ctx.profile.experience]; return ex.progressions.map((id) => ctx.lib.get(id)).find((e): e is Exercise => !!e && e.difficulty <= cap + 1); }
function bodyweight(ex: Exercise, slot: RxSlot, ctx: RxCtx): Prescription {
  const xs = usable(exposures(ctx.sessions, ex.id)), L = xs.filter((x) => !x.session.deload).at(-1), [lo, hi] = slot.repRange, limits: string[] = [], hold = painHold(ctx.sessions, ex);
  const make = (action: Prescription['action'], reps: number, reason: string): Prescription => {
    const n = action === 'deload' ? Math.max(1, Math.round(slot.sets * 0.6)) : slot.sets, open = slot.role === 'main' && ctx.profile.push !== 'steady' && ['reps-up', 'hold'].includes(action) && !ctx.rough;
    const out: Prescription = { action, reason, limits, evidence: L ? [L.session.id] : [], sets: Array.from({ length: n }, (_, i): SetTarget => ({ reps: Math.max(1, Math.round(reps)), ...(open && i === n - 1 ? { repsMax: 60 } : {}), rir: targetRir(ctx.profile.push, ex, slot.role, i === n - 1) })) };
    if (open && L && xs.length >= 2) { const prev = L.sets.at(-1)!.reps ?? reps, tf = Math.max(...L.sets.map((s) => (s.reps ?? 0) + (s.rir ?? 1))); out.forecast = { reps: Math.max(1, Math.round(tf - 0.5 - 0.6 * (n - 1) + (ctx.drift?.(ex.id) ?? 0))), sd: 1.5, naive: prev }; }
    return out;
  };
  if (!L) return make('start', lo, 'First time here. Stop well short of your limit.');
  const reps = L.sets.map((s) => s.reps ?? 0), avg = reps.reduce((a, b) => a + b, 0) / reps.length, low = Math.min(...reps), left = effortLeft(L), gap = diffDays(ctx.today, xs.at(-1)!.day);
  if (hold) { limits.push('pain'); return make('pain-hold', Math.max(1, Math.floor(low * 0.7)), `You reported pain here on ${hold.day}. Fewer reps until one pain-free session.`); }
  if (ctx.deload) return make('deload', Math.max(1, avg * 0.8), 'Easy week. Fewer sets and reps.');
  if (gap >= COMEBACK_DAYS) { limits.push('gap'); return make('comeback', Math.max(1, avg * (1 - cutFor(gap) * 1.5)), `${gap} days since the last one, so a few reps fewer.`); }
  if (ctx.rough) { limits.push('rough'); return make('hold', avg, 'Same as last time. No increases on a rough day.'); }
  if (low >= hi) { const h = harder(ex, ctx); if (h) return make('harder-variant', low, `${low} on every set. ${h.name} is the next step when you want it.`); }
  if (left === 0) return make('hold', avg, 'That was your limit last time. Same again, a little easier.');
  return make('reps-up', Math.min(Math.floor(avg) + 1, hi + 10), 'One more rep per set than last time.');
}
function timed(ex: Exercise, slot: RxSlot, ctx: RxCtx): Prescription {
  const xs = usable(exposures(ctx.sessions, ex.id)), L = xs.at(-1), hold = painHold(ctx.sessions, ex), cap = ex.modality === 'flexibility' ? 45 : 60;
  const make = (action: Prescription['action'], sec: number, reason: string): Prescription => ({ action, reason, limits: hold ? ['pain'] : [], evidence: L ? [L.session.id] : [], sets: Array.from({ length: action === 'deload' ? Math.max(1, slot.sets - 1) : slot.sets }, () => ({ sec: Math.round(sec / 5) * 5 })) });
  if (!L) return make('start', ex.difficulty >= 4 ? 10 : ex.modality === 'flexibility' ? 40 : 25, 'First time here. Stop when position slips.');
  const sec = Math.min(...L.sets.map((s) => s.sec ?? 20));
  if (hold) return make('pain-hold', Math.max(5, sec * 0.6), `You reported pain here on ${hold.day}. Shorter until one pain-free session.`);
  if (ctx.deload) return make('deload', sec, 'Easy week.');
  if (diffDays(ctx.today, L.day) >= 21) return make('comeback', Math.max(10, sec * 0.8), 'A while since the last one, so a little shorter.');
  if (sec >= cap) { const h = harder(ex, ctx); return make(h ? 'harder-variant' : 'hold', cap, h ? `${cap} seconds is enough here. ${h.name} is the next step when you want it.` : 'Long enough. Keep the position clean.'); }
  return make('reps-up', Math.min(cap, sec + 5), 'Five seconds longer than last time.');
}

export interface WarmupStep { kg: number; reps: number }
/** Ramp to the work weight. Every step must be a real change, and movements already warm get at most one. */
export function warmups(ex: Exercise, kg: number, st: Settings, warm: boolean): WarmupStep[] {
  if (!usesLoad(ex) || ['assisted', 'bodyweight_plus'].includes(ex.loading) || ex.measurement !== 'weight_reps') return [];
  const { min, step } = grid(ex, st), heavy = kg >= 100, bar = ex.loading === 'barbell';
  if (kg < min * 1.25 || (!bar && kg < 4 * step)) return [];
  const plan: [number, number][] = warm ? [[0.65, 4]] : bar ? [[min / kg <= 0.65 ? min / kg : 2, 8], [0.55, 5], [0.77, 3], ...(heavy ? [[0.9, 1] as [number, number]] : [])] : [[0.55, 8]];
  const out: WarmupStep[] = [];
  for (const [f, reps] of plan) { if (f > 1) continue; const w = roundLoad(kg * f, ex, st), last = out.at(-1)?.kg ?? 0; if (w >= last + Math.max(step, kg * 0.18) - 1e-6 && w <= kg * 0.92) out.push({ kg: w, reps }); }
  return out;
}
/** Mid-session: does the first work set say the rest should change? Null means carry on. */
export function adjustRest(ex: Exercise, target: SetTarget, set: { reps?: number; kg?: number; rir: number | null; failed?: boolean }, range: [number, number], st: Settings, painful: boolean): { kg: number; dir: 'up' | 'down' } | null {
  if (painful || !usesLoad(ex) || set.kg == null || set.reps == null || target.reps == null) return null;
  const step = grid(ex, st).step, sign = ex.loading === 'assisted' ? -1 : 1, want = target.rir ?? 2;
  if (set.failed || set.reps < Math.min(range[0], target.reps) - 1) return { kg: roundLoad(Math.max(0, set.kg - sign * Math.max(step, set.kg * 0.07)), ex, st), dir: 'down' };
  if (set.rir != null && set.rir >= 4 && set.rir - want >= 2 && set.reps >= target.reps) { const kg = roundLoad(set.kg + sign * step, ex, st); if (kg <= 0 && sign > 0) return null; if (sign > 0 && kg > set.kg * 1.1 && set.rir < 5 && kg - set.kg > step + 1e-6) return null; return kg !== set.kg ? { kg, dir: 'up' } : null; }
  return null;
}
export const lastDayBefore = (day: string) => addDays(day, -1);
