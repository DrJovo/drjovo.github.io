import type { Exercise, Session, SetLog } from '../domain/types';
import { clamp, diffDays } from '../domain/util';
import { exposures, usable, type Exposure } from './lib';

/** Epley. Simple, invertible, and within a few percent of its rivals below ten reps. */
export const oneRm = (kg: number, toFailure: number) => kg * (1 + Math.max(0, toFailure) / 30);
export const repsAt = (e1rm: number, kg: number) => (kg <= 0 ? 0 : 30 * (e1rm / kg - 1));
export const loadFor = (e1rm: number, toFailure: number) => e1rm / (1 + toFailure / 30);

/** The load the muscles feel, body included. Assistance is subtracted. */
export function feltKg(ex: Exercise, kg: number, body: number): number {
  if (ex.loading === 'assisted') return Math.max(5, body - kg);
  if (ex.loading === 'bodyweight_plus' || ex.loading === 'bodyweight') return body * (ex.bodyweightFraction ?? 1) + kg;
  return kg;
}
export const unfelt = (ex: Exercise, felt: number, body: number): number =>
  (ex.loading === 'assisted' ? Math.max(0, body - felt) : ex.loading === 'bodyweight_plus' ? Math.max(0, felt - body * (ex.bodyweightFraction ?? 1)) : felt);

export interface Estimate { e1rm: number; sd: number; n: number; day: string }
/** An unrated set is read as "about 2 left, give or take". That keeps it useful without pretending it was rated. */
export function toFailure(s: SetLog, bias: number): { reps: number; sd: number } {
  const reps = s.reps ?? 0;
  if (s.failed) return { reps, sd: 0.4 };
  if (s.rir == null) return { reps: reps + 2, sd: 1.8 };
  if (s.rirSource === 'v1-maybe-default') return { reps: reps + s.rir, sd: 1.8 };
  return { reps: reps + s.rir + (s.rir > 0 ? bias : 0), sd: 0.6 + 0.35 * s.rir };
}
function observe(x: Exposure, ex: Exercise, body: number, bias: number): { log: number; sd: number } | null {
  const seen = x.sets.filter((s) => s.quality === 'normal' && (s.reps ?? 0) >= 1 && s.reps! <= 25 && feltKg(ex, s.kg ?? 0, body) > 0).map((s) => {
    const f = toFailure(s, bias);
    return { e: oneRm(feltKg(ex, s.kg ?? 0, body), f.reps), sd: Math.hypot(f.sd / (30 + f.reps), 0.02, Math.max(0, f.reps - 8) * 0.006) };
  }).sort((a, b) => b.e - a.e).slice(0, 2);
  if (!seen.length) return null;
  const w = seen.map((s) => 1 / s.sd ** 2), t = w.reduce((a, b) => a + b, 0);
  return { log: Math.log(seen.reduce((a, s, i) => a + s.e * w[i], 0) / t), sd: Math.min(...seen.map((s) => s.sd)) };
}
/** A one-number filter: each session nudges the estimate by how much it can be trusted. A freak set is clipped, repeats are not. */
export function estimate(sessions: Session[], ex: Exercise, body: number, bias = 0, today?: string): Estimate | null {
  let m = 0, v = 0, n = 0, day = '';
  for (const x of usable(exposures(sessions, ex.id))) {
    const o = observe(x, ex, body, bias); if (!o) continue;
    if (!n) { m = o.log; v = Math.max(o.sd, 0.06) ** 2; } else {
      v += 0.0035 ** 2 * clamp(diffDays(x.day, day), 1, 60);
      const s = Math.sqrt(v + o.sd ** 2), gain = v / (v + o.sd ** 2);
      m += gain * clamp(o.log - m, -2 * s, 2 * s); v *= 1 - gain;
    }
    n++; day = x.day;
  }
  if (!n) return null;
  if (today) v += 0.0035 ** 2 * clamp(diffDays(today, day), 0, 120);
  return { e1rm: Math.exp(m), sd: Math.sqrt(v), n, day };
}
/** How many extra reps he tends to have when he rates a set. Learned only from what he later proves. */
export function effortBias(sessions: Session[], lib: Iterable<Exercise>, body: number): { bias: number; n: number } {
  let total = 0, n = 0;
  for (const ex of lib) {
    if (!['weight_reps', 'bodyweight_reps'].includes(ex.measurement)) continue;
    const xs = usable(exposures(sessions, ex.id)).slice(-12);
    for (let i = 1; i < xs.length; i++) {
      const weeks = diffDays(xs[i].day, xs[i - 1].day) / 7; if (weeks > 3) continue;
      const said = xs[i - 1].sets.filter((s) => s.rir != null && s.rir > 0 && s.rir <= 4 && s.rirSource === 'rated' && s.quality === 'normal'); if (!said.length) continue;
      const claim = Math.max(...said.map((s) => oneRm(feltKg(ex, s.kg ?? 0, body), (s.reps ?? 0) + s.rir!)));
      for (const s of xs[i].sets.slice(0, 2)) {
        if (s.quality !== 'normal' || !s.reps || s.reps > 15) continue;
        const surplus = s.reps - repsAt(claim, feltKg(ex, s.kg ?? 0, body)) - 0.4 * weeks, limit = s.failed || (s.rir === 0 && s.rirSource === 'rated');
        if (limit || surplus > 0.5) { total += clamp(surplus, -3, 4); n++; break; }
      }
    }
  }
  return { bias: clamp(total / (n + 3), -1, 3), n };
}
