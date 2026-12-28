import type { Exercise, Prescription, Profile, PushLevel, Role, Session, SetTarget, Settings } from '../domain/types';
import { addDays, clamp, diffDays, median, shortDay } from '../domain/util';
import { grid, isTimed, roundLoad, showLoad, usesLoad } from '../domain/units';
import { exposures, usable, type Exposure, type Lib } from './lib';
import { estimate, feltKg, loadFor, oneRm, repsAt, unfelt, type Estimate } from './strength';

export interface RxCtx {
  today: string; sessions: Session[]; lib: Lib; settings: Settings; profile: Pick<Profile, 'kg' | 'push' | 'experience'>;
  bias?: number; deload?: boolean; rough?: boolean; /** Mean recent forecast error for an exercise, in reps. */ drift?: (id: string) => number; /** Best recent test for an exercise, in reps or seconds. */ tested?: (id: string) => number | undefined;
}
export interface RxSlot { role: Role; sets: number; repRange: [number, number]; restSec: number }

const RISKY = ['squat', 'hinge', 'olympic', 'jump', 'horizontal_push', 'vertical_push', 'lunge'];
/** Movements where a last set may reach failure: nothing can pin him and form breaks down gently. */
export const failSafe = (ex: Exercise) => ['machine', 'cable', 'band'].includes(ex.loading) || (['dumbbell_pair', 'dumbbell_single'].includes(ex.loading) && !RISKY.includes(ex.pattern)) || (ex.pattern === 'horizontal_push' && ex.loading === 'bodyweight');
/** Reps left in reserve to aim for. Relentless reaches zero only on the last set of a fail-safe accessory. */
export function targetRir(push: PushLevel, ex: Exercise, role: Role, last: boolean): number {
  if (['olympic', 'jump', 'sprint', 'throw', 'balance'].includes(ex.pattern) || role === 'rehab' || role === 'skill') return 3;
  const base = push === 'steady' ? 3 : 2, safe = failSafe(ex) && role !== 'main';
  if (last && ['squat', 'hinge'].includes(ex.pattern) && ex.loading === 'barbell') return push === 'relentless' ? 1 : base;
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
const effortLeft = (x: Exposure): number | null => {
  // An open set is meant to end near the limit. What matters is how much was left at the reps that were asked for.
  const extra = (s: Exposure['sets'][number]) => (s.target.open ? Math.max(0, (s.reps ?? 0) - (s.target.reps ?? 0)) : 0), r = x.sets.filter((s) => (s.rir != null && s.rirSource !== 'v1-maybe-default') || extra(s) >= 2).map((s) => (s.rir ?? 0) + extra(s));
  return x.sets.some((s) => s.failed && !extra(s)) ? 0 : r.length ? Math.min(...r) : null;
};

/** Conservative first loads as a share of body weight, for a lifter with no history. Engineering choice. */
const START: Record<string, number> = { bench: 0.65, squat: 0.9, deadlift: 1.1, ohp: 0.42, row: 0.62, pullup: 0.7, clean: 0.5 };
/** Sessions in which a lift is still finding its weight: the last set is open and steps may be larger. */
export const CALIBRATE = 3;
/** An open set ends here even when there is more. Past twenty reps the strength estimate learns nothing new. */
export const stopAt = (hi: number) => clamp(hi + 10, 15, 20);
const SCALE = { new: 0.8, novice: 1, intermediate: 1.4, advanced: 1.8 };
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

/** A new plan may ask for more sets than he is used to. One more than lately is enough, and after pain three at most. */
export function capSets(ex: Exercise, asked: number, ctx: Pick<RxCtx, 'sessions'>): number {
  const lately = usable(exposures(ctx.sessions, ex.id)).slice(-4); return Math.min(asked, lately.length ? Math.max(...lately.map((x) => x.sets.length)) + 1 : asked, painHold(ctx.sessions, ex) ? 3 : asked);
}
export function prescribe(ex: Exercise, asked: RxSlot, ctx: RxCtx): Prescription {
  const slot = { ...asked, sets: capSets(ex, asked.sets, ctx) };
  if (isTimed(ex)) return timed(ex, slot, ctx);
  if (['cardio', 'sprint'].includes(ex.measurement)) return plain(ex, slot, { ...(ex.measurement === 'sprint' ? { reps: 1, meters: 30 } : { minutes: 20 }) });
  if (ex.measurement === 'distance_load') return loaded(ex, slot, ctx, true);
  const weighted = ex.loading === 'bodyweight_plus' && (usable(exposures(ctx.sessions, ex.id)).at(-1)?.sets.some((s) => (s.kg ?? 0) > 0) ?? false);
  return usesLoad(ex) || weighted ? loaded(ex, slot, ctx, false) : bodyweight(ex, slot, ctx);
}
const plain = (_ex: Exercise, slot: RxSlot, t: SetTarget): Prescription => ({ action: 'hold', reason: 'Steady work, no load to adjust.', limits: [], evidence: [], sets: Array.from({ length: slot.sets }, () => ({ ...t })) });
/** Strength holds for about three weeks off, then fades. The cut also covers lost feel and tissue tolerance. */
const cutFor = (gap: number) => (gap < 21 ? 0.05 : gap < 42 ? 0.08 : gap < 90 ? 0.18 : 0.3);
const COMEBACK_DAYS = 12;
/** Longest stretch without any training since a lift was last done. Skipping one lift while training others is no layoff, unless it lasts six weeks. */
export function layoff(sessions: Session[], since: string, today: string): number {
  let prev = since, idle = 0; for (const s of sessions) if (s.day > since && s.day < today) { idle = Math.max(idle, diffDays(s.day, prev)); prev = s.day; }
  return Math.max(idle, diffDays(today, prev), diffDays(today, since) >= 42 ? diffDays(today, since) / 2 : 0) | 0;
}

function loaded(ex: Exercise, slot: RxSlot, ctx: RxCtx, carry: boolean): Prescription {
  const { settings: st, today } = ctx, body = ctx.profile.kg ?? 72, [lo, hi] = carry ? [1, 1] : slot.repRange, u = st.units, help = ex.loading === 'assisted';
  const all = usable(exposures(ctx.sessions, ex.id)), xs = all.filter((x) => !x.session.deload), L = xs.at(-1), step = grid(ex, st).step, limits: string[] = [];
  const say = (kg: number) => showLoad(kg, u, ex), hold = painHold(ctx.sessions, ex), pushing = ctx.profile.push, tr = targetRir(pushing, ex, slot.role, false);
  const est = estimate(ctx.sessions, ex, body, ctx.bias, today) ?? undefined, finding = xs.length < CALIBRATE, stop = stopAt(hi);
  const make = (action: Prescription['action'], kg: number, reps: number, reason: string): Prescription => {
    kg = roundLoad(Math.max(0, kg), ex, st, help ? 'up' : 'near'); const n = action === 'deload' ? Math.max(1, Math.round(slot.sets * 0.6)) : slot.sets, r = clamp(Math.round(reps), 1, 30);
    const open = !carry && ((slot.role === 'main' && pushing !== 'steady') || finding) && !['pain-hold', 'deload', 'comeback'].includes(action) && !ctx.rough && !['olympic', 'jump'].includes(ex.pattern);
    const sets = Array.from({ length: n }, (_, i): SetTarget => { const last = i === n - 1, rir = action === 'pain-hold' || action === 'deload' ? 4 : action === 'start' ? 3 : targetRir(pushing, ex, slot.role, last); return carry ? { meters: 30, kg, rir } : { reps: r, ...(open && last ? { repsMax: stop, open: true } : {}), kg, rir }; });
    const out: Prescription = { action, reason, limits, evidence: L ? [L.session.id] : [], sets };
    // Only call a number when there is something to base it on. Long sets and new lifts say too little.
    if (open && slot.role === 'main' && est && L && est.n >= 3 && est.sd < 0.07 && (L.sets.at(-1)!.reps ?? 99) <= 15) {
      // Mostly his own last set carried over to today's weight, which already contains fatigue and where he stops. The strength estimate steadies it.
      const l = L.sets.at(-1)!, prev = l.reps ?? r, own = repsAt(oneRm(feltKg(ex, l.kg ?? 0, body), prev), feltKg(ex, kg, body)), model = repsAt(est.e1rm, feltKg(ex, kg, body)) - 1 - 0.45 * (n - 1);
      const raw = (l.quality === 'normal' ? 0.7 * own + 0.3 * model : model) + 0.2 + (ctx.drift?.(ex.id) ?? 0);
      out.forecast = { reps: Math.round(clamp(raw, 1, stop)), sd: Math.max(1, est.sd * 30 + 0.6), naive: prev };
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
  const gap = layoff(ctx.sessions, all.at(-1)!.day, today), dir = help ? -1 : 1, lighter = (share: number) => roundLoad(help ? kg0 + body * share : kg0 * (1 - share), ex, st, help ? 'up' : 'down');
  if (hold) {
    limits.push('pain');
    const base = help ? Math.max(kg0, hold.kg) : Math.min(kg0, hold.kg), kg = roundLoad(help ? base + body * 0.1 : base * (hold.level >= 2 ? 0.8 : 0.9), ex, st, help ? 'up' : 'down');
    return make('pain-hold', kg, Math.min(hi, Math.max(lo, low)), `You reported pain here on ${shortDay(hold.day)}. It stays light until one pain-free session.`);
  }
  if (ctx.deload) return make('deload', help ? kg0 : roundLoad(kg0 * 0.9, ex, st, 'down'), Math.max(lo, Math.min(hi, low)), 'Easy week. Fewer sets and a little less weight.');
  if (gap >= COMEBACK_DAYS) {
    limits.push('gap');
    // Under three weeks strength is still there. If the last time was not a fight, only a rep comes off.
    if (gap < 21 && left !== 0 && !L.sets.some((s) => s.failed)) return make('comeback', kg0, clamp(low - 1, lo, hi), `${gap} days since the last one. Strength keeps that long, so ${say(kg0)} again, without pushing the reps.`);
    const cut = lighter(cutFor(gap)); if (help || !est) return make('comeback', cut, clamp(low, lo, hi), `${gap} days since the last one, so a little lighter. It comes back fast.`);
    // If the last weight was easy, the lost strength may not need a lighter bar at all.
    const spare = roundLoad(unfelt(ex, loadFor(est.e1rm * Math.exp(-est.sd) * (1 - cutFor(gap)), lo + 5), body), ex, st, 'down'), kg = Math.min(kg0, Math.max(cut, spare)), off = Math.round((1 - kg / kg0) * 100);
    return make('comeback', kg, clamp(low, lo, Math.min(hi, lo + 3)), off > 0 ? `${gap} days since the last one, so about ${off}% off. It comes back fast.` : `${gap} days since the last one. ${say(kg)} was easy enough to pick up where you stopped.`);
  }

  // Main barbell lifts for a newer lifter move up from the middle of the range. Everything else fills the range first.
  const linear = slot.role === 'main' && ex.loading === 'barbell' && (ctx.profile.experience === 'new' || ctx.profile.experience === 'novice');
  const top = linear ? Math.min(hi, lo + 2) : hi, full = L.sets.length >= Math.min(2, slot.sets);
  const next = roundLoad(kg0 + dir * step, ex, st), after = (kg: number) => (est ? repsAt(est.e1rm * Math.exp(-0.25 * est.sd), feltKg(ex, kg, body)) : repsAt(oneRm(feltKg(ex, kg0, body), low + (left ?? 1)), feltKg(ex, kg, body)));
  const fade = 0.4 * (slot.sets - 1), atTop = low >= top, before = P && Math.abs(typical(P) - kg0) < 1e-6 && Math.min(...P.sets.map((s) => s.reps ?? 0)) >= top - 1 && !P.sets.some((s) => s.failed);
  const short = low < lo || (L.sets.some((s) => s.failed) && low < lo + 1);
  const shortBefore = P && Math.abs(typical(P) - kg0) < 1e-6 && Math.min(...P.sets.map((s) => (carry ? 1 : s.reps ?? 0))) < lo;
  if (short) {
    if (shortBefore) return make('ease', help ? lighter(0.05) : Math.min(lighter(0.05), kg0 - step), Math.min(hi, lo + 1), `Two sessions short at ${say(kg0)}. A small step back, then up again.`);
    return make('hold', kg0, Math.max(lo, low), `Short of ${lo} last time. One session says little, so ${say(kg0)} again.`);
  }
  if (ctx.rough) { limits.push('rough'); return make('hold', kg0, clamp(low, lo, Math.max(hi, low)), `Same as last time. No increases on a rough day.`); }
  if (L.log.rx?.action === 'comeback' && P && full && (left == null || left >= 1) && dir * typical(P) > dir * kg0 + 1e-6) {
    const back = help ? Math.max(typical(P), kg0 - 2 * step) : Math.max(next, roundLoad(Math.min(typical(P), kg0 * 1.15), ex, st, 'down'));
    if (after(back) >= lo) { limits.push('jump-cap'); return make('load-up', back, clamp(after(back) - tr - fade, lo, hi), `The comeback session held, so back to ${say(back)}.`); }
  }
  const easy = L.sets.filter((s) => s.rir != null && s.rirSource === 'rated' && s.rir >= tr + 2 && (s.reps ?? 0) >= lo);
  const most = Math.max(...reps), proven = most >= hi + 3 && low >= lo, far = most >= hi + 8;
  if (full && (easy.length >= 2 || proven) && est) {
    const want = unfelt(ex, loadFor(est.e1rm * Math.exp(-est.sd), Math.min(top, lo + 2) + tr), body), cap = help ? Math.max(kg0 - 2 * step, 0) : finding ? Math.max(kg0 + step, kg0 * 1.35) : far ? Math.max(kg0 + step, kg0 * 1.2) : Math.max(kg0 + step, roundLoad(Math.min(kg0 + 2 * step, kg0 * 1.1), ex, st, 'down'));
    const kg = help ? Math.max(cap, Math.min(next, roundLoad(want, ex, st, 'up'))) : roundLoad(Math.min(cap, Math.max(next, want)), ex, st, 'down');
    if (Math.abs(kg - kg0) > 1e-6 && after(kg) >= lo - 0.5) { if (!help && kg >= cap - 1e-6) limits.push('jump-cap'); return make('load-up', kg, clamp(after(kg) - tr - fade, lo, hi), proven ? `You got ${most} at ${say(kg0)}, well past the ${hi} that counts as enough, so ${say(kg)} today.` : `Every set had ${Math.min(...easy.map((s) => s.rir!))} or more left, so ${say(kg)} today.`); }
  }
  if (carry && full && (left == null ? !!P : left >= 1)) return make('load-up', next, 1, `Last carry was solid, so ${say(next)}.`);
  if (atTop && full) {
    const earned = left == null ? !!before : left >= Math.max(0, tr - 1), maxed = help && kg0 <= 0;
    if (!earned) { limits.push(left == null ? 'unrated' : 'effort'); return make('hold', kg0, clamp(low, lo, Math.max(hi, low)), left == null ? `Reps are there. One more like it, or an effort rating, and ${say(next)} is next.` : `Reps are there but it was close to the limit. Own ${say(kg0)} once more.`); }
    if (!maxed && after(next) - Math.max(0, tr - 1) >= lo - 0.5) return make('load-up', next, clamp(after(next) - tr - fade, lo, hi), `${low}${reps.some((r) => r !== low) ? ' or more' : ''} on every set at ${say(kg0)}, so ${say(next)} today.`);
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
    const out: Prescription = { action, reason, limits, evidence: L ? [L.session.id] : [], sets: Array.from({ length: n }, (_, i): SetTarget => ({ reps: Math.max(1, Math.round(reps)), ...(open && i === n - 1 ? { repsMax: 60, open: true } : {}), rir: targetRir(ctx.profile.push, ex, slot.role, i === n - 1) })) };
    if (open && L && xs.length >= 2) { const prev = L.sets.at(-1)!.reps ?? reps, bump = xs.length >= 3 ? 0.35 : 0; out.forecast = { reps: Math.max(1, Math.round(prev + bump + (ctx.drift?.(ex.id) ?? 0))), sd: 1.5, naive: prev }; }
    return out;
  };
  const best = ctx.tested?.(ex.id);
  if (!L && best) return make('start', clamp(Math.round(best * 0.65), 1, hi), `Your test was ${best}. Sets start at about two thirds of that.`);
  if (!L) return make('start', lo, 'First time here. Stop well short of your limit.');
  const reps = L.sets.map((s) => s.reps ?? 0), avg = reps.reduce((a, b) => a + b, 0) / reps.length, low = Math.min(...reps), left = effortLeft(L), gap = layoff(ctx.sessions, xs.at(-1)!.day, ctx.today);
  if (hold) { limits.push('pain'); return make('pain-hold', Math.max(1, Math.floor(low * 0.7)), `You reported pain here on ${shortDay(hold.day)}. Fewer reps until one pain-free session.`); }
  if (ctx.deload) return make('deload', Math.max(1, avg * 0.8), 'Easy week. Fewer sets and reps.');
  if (gap >= COMEBACK_DAYS) { limits.push('gap'); return make('comeback', Math.max(1, Math.min(avg - 1, avg * (1 - cutFor(gap) * 1.5))), `${gap} days since the last one, so a few reps fewer.`); }
  if (ctx.rough) { limits.push('rough'); return make('hold', avg, 'Same as last time. No increases on a rough day.'); }
  if (low >= hi) { const h = harder(ex, ctx); if (h) return make('harder-variant', low, `${low} on every set. ${h.name} is the next step when you want it.`); }
  if (left === 0) return make('hold', avg, 'That was your limit last time. Same again, a little easier.');
  return make('reps-up', Math.min(Math.floor(avg) + 1, hi + 10), 'One more rep per set than last time.');
}
function timed(ex: Exercise, slot: RxSlot, ctx: RxCtx): Prescription {
  const xs = usable(exposures(ctx.sessions, ex.id)), L = xs.at(-1), hold = painHold(ctx.sessions, ex), cap = ex.modality === 'flexibility' ? 45 : 60;
  const make = (action: Prescription['action'], sec: number, reason: string): Prescription => ({ action, reason, limits: hold ? ['pain'] : [], evidence: L ? [L.session.id] : [], sets: Array.from({ length: action === 'deload' ? Math.max(1, slot.sets - 1) : slot.sets }, () => ({ sec: Math.round(sec / 5) * 5 })) });
  const best = ctx.tested?.(ex.id);
  if (!L && best) return make('start', clamp(best * 0.65, 5, cap), `Your test was ${Math.round(best)} seconds. Sets start at about two thirds of that.`);
  if (!L) return make('start', ex.difficulty >= 4 ? 10 : ex.modality === 'flexibility' ? 40 : 25, 'First time here. Stop when position slips.');
  const sec = Math.min(...L.sets.map((s) => s.sec ?? 20));
  if (hold) return make('pain-hold', Math.max(5, sec * 0.6), `You reported pain here on ${shortDay(hold.day)}. Shorter until one pain-free session.`);
  if (ctx.deload) return make('deload', sec, 'Easy week.');
  if (layoff(ctx.sessions, L.day, ctx.today) >= 21) return make('comeback', Math.max(10, sec * 0.8), 'A while since the last one, so a little shorter.');
  if (sec >= cap) { const h = harder(ex, ctx); return make(h ? 'harder-variant' : 'hold', cap, h ? `${cap} seconds is enough here. ${h.name} is the next step when you want it.` : 'Long enough. Keep the position clean.'); }
  return make('reps-up', Math.min(cap, sec + 5), 'Five seconds longer than last time.');
}

/** No measurable gain over the last four normal sessions, spread over at least two weeks. */
export function stalled(sessions: Session[], ex: Exercise): boolean {
  const x = usable(exposures(sessions, ex.id)).filter((q) => !q.session.deload).slice(-4); if (x.length < 4 || !usesLoad(ex) || diffDays(x[3].day, x[0].day) < 14) return false;
  const v = x.map((q) => Math.max(...q.sets.map((s) => oneRm(s.kg ?? 0, s.reps ?? 0)))); return Math.max(...v.slice(1)) <= v[0] * 1.012;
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
export function adjustRest(ex: Exercise, target: SetTarget, set: { reps?: number; kg?: number; rir: number | null; failed?: boolean }, range: [number, number], st: Settings, painful: boolean, finding = false): { kg: number; dir: 'up' | 'down' } | null {
  if (painful || !usesLoad(ex) || set.kg == null || set.reps == null || target.reps == null) return null;
  const step = grid(ex, st).step, sign = ex.loading === 'assisted' ? -1 : 1, want = target.rir ?? 2;
  if (set.failed || set.reps < Math.min(range[0], target.reps) - 1) return { kg: roundLoad(Math.max(0, set.kg - sign * Math.max(step, set.kg * 0.07)), ex, st), dir: 'down' };
  // Nothing left at the bottom of the range means the next set would come up short.
  if (set.rir === 0 && want >= 1 && set.reps <= range[0] && set.kg > step) return { kg: roundLoad(Math.max(0, set.kg - sign * step), ex, st), dir: 'down' };
  if (finding && sign > 0 && set.rir != null && set.rir >= 4 && set.reps >= target.reps) { const kg = Math.max(set.kg + step, roundLoad(set.kg * 1.15, ex, st)); return { kg, dir: 'up' }; }
  if (set.rir != null && set.rir >= 4 && set.rir - want >= 2 && set.reps >= target.reps) { const kg = roundLoad(set.kg + sign * step, ex, st); if (kg <= 0 && sign > 0) return null; if (sign > 0 && kg > set.kg * 1.1 && set.rir < 5 && kg - set.kg > step + 1e-6) return null; return kg !== set.kg ? { kg, dir: 'up' } : null; }
  return null;
}
export const lastDayBefore = (day: string) => addDays(day, -1);
