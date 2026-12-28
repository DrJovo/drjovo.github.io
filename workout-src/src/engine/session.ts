import type { AppData, CheckIn, Exercise, ExerciseLog, Injury, Place, Prescription, Role, Session, SetLog, Slot } from '../domain/types';
import { addDays, diffDays, mean, sum } from '../domain/util';
import { isTimed, usesLoad } from '../domain/units';
import { allowed, available, exOf, exposures, hurtBy, regionOf, usable, type Lib } from './lib';
import { choose, isDeloadWeek, slotMinutes, type PickCtx } from './planner';
import { capSets, prescribe, warmups, type RxCtx } from './progress';
import { MARK_OF } from './commit';
import { effortBias } from './strength';
import { awayOn, templateById } from './week';

export interface Built { session: Session; minutes: number; dropped: string[]; notes: string[]; drills: string[] }
export interface BuildOpts { rx?: typeof prescribe; minutes?: number; placeId?: string; only?: 'first' | 'minimum'; feel?: CheckIn['feel']; deload?: boolean }
export const checkinOn = (d: AppData, day: string) => d.checkins.filter((c) => c.day === day).at(-1) ?? null;

/** Forecast misses pull the next forecast by at most two reps. */
export function forecastDrift(d: Pick<AppData, 'forecasts'>, id: string): number { const xs = d.forecasts.filter((f) => f.exerciseId === id && f.actual != null).slice(-5); return xs.length ? Math.max(-2, Math.min(2, (sum(xs.map((f) => f.actual! - f.reps)) / (xs.length + 2)))) : 0; }
export function rxCtx(d: AppData, lib: Lib, today: string, extra: Partial<RxCtx> = {}): RxCtx {
  return { today, sessions: d.sessions, lib, settings: d.settings, profile: d.profile, bias: effortBias(d.sessions.slice(-60), lib.values(), d.profile.kg ?? 72).bias, drift: (id) => forecastDrift(d, id), tested: (id) => d.marks.filter((m) => m.markId === MARK_OF[id] && m.day <= today && diffDays(today, m.day) <= 180).sort((a, b) => (a.day < b.day ? -1 : 1)).at(-1)?.value, ...extra };
}
/** Real minutes against the estimate, from his own finished sessions. 1 until there are three. */
export function pace(sessions: Session[]): number {
  const r = sessions.filter((s) => s.status === 'done' && !s.suspicious && s.minutes && s.kind === 'plan').slice(-8).map((s) => s.minutes! / Math.max(8, 4 + sum(s.exercises.filter((e) => !e.skipped).map((e) => 1.4 + (e.role === 'main' ? 3 : 0) + (e.sets.filter((x) => x.done && x.kind === 'work').length * (45 + e.restSec)) / 60))));
  return r.length < 3 ? 1 : Math.max(0.75, Math.min(1.4, mean(r)));
}
const sid = (day: string, n: number, i: number) => `${day}:${n}:${i}`;
export function toLog(ex: Exercise, slot: Pick<Slot, 'role' | 'repRange' | 'restSec'>, rx: Prescription, key: string, warm: { kg: number; reps: number }[]): ExerciseLog {
  const sets: SetLog[] = [...warm.map((w, i): SetLog => ({ id: `${key}:w${i}`, kind: 'warmup', target: { kg: w.kg, reps: w.reps }, done: false, rir: null, quality: 'normal' })), ...rx.sets.map((t, i): SetLog => ({ id: `${key}:s${i}`, kind: 'work', target: t, done: false, rir: null, quality: 'normal' }))];
  return { id: key, exerciseId: ex.id, role: slot.role, sets, restSec: slot.restSec, repRange: slot.repRange, rx };
}
const PAIRS: [string, string][] = [['elbow_flexion', 'elbow_extension'], ['horizontal_push', 'horizontal_pull'], ['vertical_push', 'vertical_pull'], ['shoulder_isolation', 'core'], ['calf_raise', 'core'], ['knee_flexion', 'knee_extension'], ['shoulder_isolation', 'calf_raise'], ['hip_extension', 'core']];
const pairs = (a: Exercise, b: Exercise) => PAIRS.some(([x, y]) => (a.pattern.startsWith(x) && b.pattern.startsWith(y)) || (a.pattern.startsWith(y) && b.pattern.startsWith(x)));
const VALUE: Record<Role, number> = { rehab: 9, skill: 7, power: 6, main: 10, secondary: 6, accessory: 3, core: 2.5, conditioning: 4, mobility: 1 };

/** Turns a plan day into today's session: place, injuries, clock and readiness all applied, in that order. */
export function buildSession(d: AppData, lib: Lib, today: string, templateId: string, now: string, o: BuildOpts = {}): Built {
  const plan = d.plan!, t = templateById(plan, templateId)!, away = awayOn(d.away, today), p = d.profile;
  const place: Place = p.places.find((x) => x.id === (o.placeId ?? away?.placeId ?? p.placeId)) ?? p.places[0];
  const feel = o.feel ?? checkinOn(d, today)?.feel, deload = o.deload ?? ((isDeloadWeek(plan, today) && earnedRest(d, today)) || away?.kind === 'exams'), notes: string[] = [], injuries = d.injuries.filter((i) => i.status === 'active');
  const ctx = rxCtx(d, lib, today, { deload, rough: feel === 'rough' }), used = new Map<string, number>(), pick: PickCtx = { lib, profile: p, injuries, place, sessions: d.sessions, today, seed: `${plan.id}:${t.id}:${place.id}`, used, block: plan.block };
  let rows = t.slots.map((slot) => {
    let ex = exOf(lib, slot.exerciseId);
    if (!available(ex, place) || !allowed(ex, p, injuries)) {
      const hurt = injuries.find((i) => hurtBy(ex, i.region)), alt = choose({ role: slot.role, patterns: [ex.pattern, ...slot.patterns.filter((x) => x !== ex.pattern)] }, pick);
      if (hurt) notes.push(alt ? `${alt.name} instead of ${ex.name.toLowerCase()}, to spare your ${regionOf(hurt.region).replace('_', ' ')}.` : `${ex.name} is out while your ${regionOf(hurt.region).replace('_', ' ')} settles.`);
      if (!alt) return null; ex = alt;
    }
    used.set(ex.id, 1);
    const range: [number, number] = usesLoad(ex) || isTimed(ex) ? slot.repRange : ex.repRange ?? [6, 15];
    return { ex, slot: { ...slot, repRange: range, sets: feel === 'rough' && slot.role !== 'main' ? Math.max(1, slot.sets - 1) : slot.sets }, rest: slot.restSec, group: undefined as string | undefined };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  if (feel === 'rough') notes.push('One set fewer on the smaller lifts, and no increases.');
  if (deload) notes.push(away?.kind === 'exams' ? 'Exam week: shorter and lighter, just enough to keep what you have.' : 'Easy week. It ends the block.');
  const k = pace(d.sessions), cap = o.only === 'minimum' ? 15 : o.minutes ?? (away?.kind === 'exams' ? Math.min(30, p.minutes) : p.minutes), dropped: string[] = [];
  for (const r of rows) r.slot = { ...r.slot, sets: capSets(r.ex, r.slot.sets, ctx) };
  const est = () => k * (4 + sum(rows.map((r) => slotMinutes(deload ? Math.max(1, Math.round(r.slot.sets * 0.6)) : r.slot.sets, r.group ? r.rest * 0.45 : r.rest, r.slot.role, r.ex))));
  if (o.only === 'first') { dropped.push(...rows.slice(1).map((r) => r.ex.name)); rows = rows.slice(0, 1); }
  // Too long? Pair small lifts first, then trim sets, then drop what matters least. Main lifts keep their rest.
  if (est() > cap * 1.05) for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { const a = rows[i], b = rows[j]; if (est() > cap * 1.05 && !a.group && !b.group && a.slot.role !== 'main' && b.slot.role !== 'main' && pairs(a.ex, b.ex)) { a.group = b.group = `g${i}`; rows.splice(j, 1); rows.splice(i + 1, 0, b); } }
  const cut: typeof rows = [];
  while (est() > cap * 1.05 && rows.length > 1) {
    const fat = rows.filter((r) => r.slot.sets > 2 && (r.slot.role !== 'main' || r.slot.sets > 3)).sort((a, b) => VALUE[a.slot.role] - VALUE[b.slot.role])[0];
    if (fat && est() < cap * 1.35) { fat.slot.sets--; continue; }
    let w = rows.length - 1; for (let i = rows.length - 1; i > 0; i--) if (VALUE[rows[i].slot.role] < VALUE[rows[w].slot.role]) w = i;
    const [out] = rows.splice(w, 1); cut.push(out); dropped.push(out.ex.name); for (const r of rows) if (r.group && r.group === out.group) r.group = undefined;
  }
  while (est() > cap * 1.05 && rows[0]?.slot.sets > 2) rows[0].slot.sets--;
  // Dropping a big lift can leave a hole. Two sets of it are better than an empty quarter of an hour.
  for (const r of cut.sort((a, b) => VALUE[b.slot.role] - VALUE[a.slot.role])) { if (est() > cap * 0.85) break; const row = { ...r, group: undefined, slot: { ...r.slot, sets: Math.min(2, r.slot.sets) } }; rows.push(row); if (est() > cap * 1.05) rows.pop(); else dropped.splice(dropped.indexOf(r.ex.name), 1); }
  const warmPatterns = new Set<string>();
  const exercises = rows.map((r, n) => {
    const rx = (o.rx ?? prescribe)(r.ex, r.slot, ctx), kg = rx.sets[0]?.kg ?? 0, fam = `${r.ex.pattern}`.replace(/horizontal_|vertical_/, ''), log = toLog(r.ex, r.slot, rx, sid(today, n, 0), warmups(r.ex, kg, d.settings, warmPatterns.has(fam)));
    warmPatterns.add(fam); if (r.group) { log.group = r.group; log.restSec = Math.round(r.rest * 0.45 / 5) * 5; } return log;
  });
  const session: Session = { id: `s:${now}`, day: today, name: t.name, kind: 'plan', status: 'partial', startedAt: now, planId: plan.id, templateId: t.id, placeId: place.id, exercises, ...(deload ? { deload: true } : {}), ...(o.only === 'first' ? { format: 'first' } : {}) };
  return { session, minutes: Math.round(est()), dropped, notes, drills: drills(lib, exercises.map((e) => exOf(lib, e.exerciseId)), place, p.cannot.map((c) => c.ref)) };
}
/** Two or three warm-up moves that match what is coming. */
export function drills(lib: Lib, exs: Exercise[], place: Place, avoid: string[]): string[] {
  const legs = exs.some((e) => ['squat', 'hinge', 'lunge', 'jump'].includes(e.pattern)), up = exs.some((e) => /push|pull|shoulder/.test(e.pattern));
  return [...(legs ? ['squat-to-stand', 'leg-swings-front', 'glute-bridge'] : []), ...(up ? ['arm-circles', 'scapular-wall-slides', 'inchworm'] : []), 'cat-cow'].filter((id) => { const e = lib.get(id); return e && available(e, place) && !avoid.includes(id) && !e.stresses.some((s) => avoid.includes(s)); }).slice(0, 3);
}

/** Alternatives for a swap. The reason changes what counts as a good answer. */
export function swapOptions(d: AppData, lib: Lib, log: ExerciseLog, reason: 'taken' | 'missing' | 'hurts' | 'dislike' | 'other', session: Session, today: string, region?: string): { ex: Exercise; why: string }[] {
  const from = exOf(lib, log.exerciseId), p = d.profile, place = p.places.find((x) => x.id === (session.placeId ?? p.placeId)) ?? p.places[0], used = new Set(session.exercises.map((e) => e.exerciseId));
  const share = (e: Exercise) => e.primary.filter((m) => from.primary.includes(m)).length / Math.max(1, from.primary.length), gear = (e: Exercise) => e.equipment.some((q) => q !== 'bench' && from.equipment.includes(q));
  return [...lib.values()].filter((e) => !used.has(e.id) && e.id !== from.id && available(e, place) && allowed(e, p, d.injuries) && e.difficulty <= 4 && (e.pattern === from.pattern || from.substitutes.includes(e.id) || (share(e) >= 0.5 && e.pattern.split('_')[1] === from.pattern.split('_')[1])) && !e.tags.includes('no-plan') && e.measurement !== 'cardio')
    .filter((e) => (reason === 'hurts' ? !(region && hurtBy(e, region)) && e.stresses.filter((s) => from.stresses.includes(s)).length < Math.max(1, from.stresses.length) : reason === 'missing' || reason === 'taken' ? !gear(e) || from.substitutes.includes(e.id) : true))
    .map((ex) => {
      const seen = usable(exposures(d.sessions, ex.id)).at(-1); let x = share(ex) * 4 + (ex.pattern === from.pattern ? 2 : 0) + (from.substitutes.includes(ex.id) ? 2 : 0) + (seen ? 1.5 : 0) + (p.likes.includes(ex.id) ? 1 : 0) - Math.max(0, ex.difficulty - 3);
      if (reason === 'taken' && gear(ex)) x -= 3; if (reason === 'hurts') x += (ex.loading === 'cable' || ex.loading === 'machine' ? 1 : 0) - ex.fatigue.axial * 0.5; if (reason === 'dislike') x += ex.loading !== from.loading ? 1 : 0;
      return { ex, x, why: seen ? `Done ${diffDays(today, seen.day)} days ago` : share(ex) >= 1 ? 'Same muscles' : 'Close match' };
    }).sort((a, b) => b.x - a.x || (a.ex.id < b.ex.id ? -1 : 1)).slice(0, 5).map(({ ex, why }) => ({ ex, why }));
}

/** An easy week only helps after real training. Skip it when most of the block was missed anyway. */
export const earnedRest = (d: AppData, today: string) => d.sessions.filter((s) => s.kind === 'plan' && s.day >= addDays(today, -28) && s.day < today).length >= Math.max(3, d.profile.days.length * 4 * 0.6 - 1);
/** Signals that he needs an easy week now. Two different ones must agree. */
export function deloadSignals(d: AppData, today: string): string[] {
  const from = addDays(today, -9), recent = d.sessions.filter((s) => s.day >= from && !s.suspicious), out: string[] = [];
  if (d.sessions.some((s) => s.deload && s.day >= addDays(today, -21))) return [];
  const eased = new Set(recent.flatMap((s) => s.exercises.filter((e) => e.repRange && e.role !== 'accessory' && e.sets.some((x) => x.done && x.kind === 'work' && (x.failed || (x.reps ?? 99) < e.repRange![0]))).map((e) => e.exerciseId)));
  if (eased.size >= 2) out.push(`${eased.size} lifts fell short in nine days`);
  if (d.checkins.filter((c) => c.day >= from && c.feel === 'rough').length >= 3) out.push('three rough check-ins in nine days');
  const eff = recent.map((s) => s.effort).filter((x): x is number => x != null); if (eff.length >= 3 && mean(eff) >= 9) out.push('sessions averaging 9 or more out of 10');
  return out;
}
export const activeInjury = (d: AppData): Injury | null => d.injuries.filter((i) => i.status === 'active').at(-1) ?? null;
/** Fever, a warning sign or a sick note ends training advice for the day. No other rule may override this. */
export function trainingStop(d: AppData, today: string): 'warning' | 'fever' | null { const c = checkinOn(d, today); return c?.warning ? 'warning' : c?.ill === 'fever' ? 'fever' : null; }
