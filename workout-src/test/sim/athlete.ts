import type { AppData, Exercise, ExerciseLog, Prescription, Profile, Session, SetLog } from '../../src/domain/types';
import raw from '../../src/content/library.json';
import { addDays, clamp, mean, rng, weekStart } from '../../src/domain/util';
import { grid, isTimed, roundLoad, usesLoad } from '../../src/domain/units';
import { closeSession, records, renewPlan, rollBlock, settleForecasts } from '../../src/engine/finish';
import { exOf, exposures, makeLib, type Lib } from '../../src/engine/lib';
import { makePlan } from '../../src/engine/planner';
import { adjustRest, painHold, type RxCtx, type RxSlot } from '../../src/engine/progress';
import { buildSession, deloadSignals, trainingStop } from '../../src/engine/session';
import { estimate } from '../../src/engine/strength';
import { nextPlanned, plannedFor, repairWeek } from '../../src/engine/week';
import { emptyData } from '../../src/store/defaults';

export const LIB: Lib = makeLib(raw as unknown as Exercise[]);
export const START = '2027-01-04';
export interface Athlete {
  name: string; profile?: Partial<Profile>; talent?: number; years?: number; /** Added to true reps left before he reports it. */ says?: number; rates?: number; toFailure?: boolean;
  adherence?: (day: number, r: () => number) => boolean; pain?: (day: number, ex: Exercise, r: () => number) => 0 | 1 | 2 | 3; ill?: (day: number) => 'fever' | 'mild' | null; feel?: (day: number, r: () => number) => 'good' | 'okay' | 'rough';
  setup?: (d: AppData) => void; daily?: (d: AppData, day: number, today: string) => void; noise?: number; chaos?: boolean; accepts?: number;
}
const FAMILY: Record<string, number> = { squat: 1.15, deadlift: 1.45, bench: 0.85, ohp: 0.55, row: 0.8, pullup: 0.95, clean: 0.7 };
/** The hidden truth uses a different rep curve from the engine on purpose (exponential, after Wathan). */
export function trueReps(max: number, kg: number): number { const f = kg / max; if (f >= 1.0) return 0; if (f <= 0.5) return 45; return clamp(-Math.log((f * 100 - 48.8) / 53.8) / 0.075, 0, 45); }

class Body {
  gain = new Map<string, number>(); tired = new Map<string, number>(); whole = 0; r: () => number; reps = new Map<string, number>();
  constructor(public a: Athlete, public kg: number, seed: string) { this.r = rng(`${a.name}:${seed}`); }
  norm() { return Math.sqrt(-2 * Math.log(this.r() + 1e-12)) * Math.cos(2 * Math.PI * this.r()); }
  key(ex: Exercise) { return ex.strengthRef?.family ?? ex.pattern; }
  base(ex: Exercise) { const t = (this.a.talent ?? 1) * (1 + 0.18 * (this.a.years ?? 0.4)); if (ex.strengthRef) return this.kg * FAMILY[ex.strengthRef.family] * ex.strengthRef.ratio * t; return this.kg * (ex.loading === 'dumbbell_pair' || ex.loading === 'dumbbell_single' ? 0.13 : 0.45) * t; }
  /** Today's real one-rep max: base, plus what training built, less fatigue. */
  max(ex: Exercise) { const k = this.key(ex); return this.base(ex) * (1 + (this.gain.get(k) ?? 0)) * (1 - Math.min(0.25, (this.tired.get(k) ?? 0) + this.whole * 0.5)); }
  train(ex: Exercise, sets: { left: number }[]) {
    const k = this.key(ex), g = this.gain.get(k) ?? 0, room = Math.max(0.02, 1 - g / (0.75 / (1 + (this.a.years ?? 0.4) * 0.6))), hard = sets.filter((s) => s.left <= 4).length;
    this.gain.set(k, g + 0.0042 * room * Math.min(1.6, Math.sqrt(hard)) / Math.sqrt(1 + (this.a.years ?? 0.4)));
    this.tired.set(k, (this.tired.get(k) ?? 0) + sets.reduce((a, s) => a + (s.left <= 0 ? 0.012 : s.left <= 2 ? 0.006 : 0.003), 0)); this.whole += sets.reduce((a, s) => a + (s.left <= 0 ? 0.004 : 0.0015), 0) * ex.fatigue.systemic / 3;
  }
  sleep() { for (const [k, v] of this.tired) this.tired.set(k, v * 0.68); this.whole *= 0.76; for (const [k, v] of this.gain) this.gain.set(k, v * 0.9992); }
}
export interface Run { data: AppData; missed: number; sets: number; fails: number; risky: number; gain: number; violations: string[]; forecasts: { ours: number; naive: number; n: number; within: number }; estErr: number; weeks: number; trained: number; stops: number; repairs: number; minutes: number[]; first?: number; last?: number; body: Body }
const RISK = ['squat', 'hinge', 'olympic'];

/** Standard double progression, the simple rule the engine has to match or beat. */
export const baseline = (b: Body) => (ex: Exercise, slot: RxSlot, ctx: RxCtx): Prescription => {
  const L = exposures(ctx.sessions, ex.id).at(-1), [lo, hi] = slot.repRange, mk = (t: object): Prescription => ({ action: 'hold', reason: '', limits: [], evidence: [], sets: Array.from({ length: slot.sets }, () => ({ ...t })) });
  if (isTimed(ex)) return mk({ sec: Math.min(60, (L?.sets[0].sec ?? 25) + (L ? 5 : 0)) }); if (['cardio', 'sprint'].includes(ex.measurement)) return mk({ minutes: 20 }); if (ex.measurement === 'distance_load') return mk({ meters: 30, kg: L?.sets[0].kg ?? 10 });
  if (!usesLoad(ex)) return mk({ reps: L ? Math.min(...L.sets.map((s) => s.reps ?? lo)) + 1 : lo, rir: 2 });
  // The baseline lifter is handed a well-chosen first weight, taken from his true strength. The engine never gets that help.
  if (!L) return mk({ kg: ex.loading === 'assisted' ? 25 : roundLoad(b.max(ex) * (hi > 10 ? 0.6 : 0.7), ex, ctx.settings, 'down'), reps: lo, rir: 2 });
  const kg = L.sets[0].kg ?? 0, low = Math.min(...L.sets.map((s) => s.reps ?? 0)); return low >= hi ? mk({ kg: kg + grid(ex, ctx.settings).step, reps: lo, rir: 2 }) : mk({ kg, reps: Math.max(lo, Math.min(hi, low + 1)), rir: 2 });
};

export interface Hooks { morning?: (d: AppData, today: string) => void; set?: (d: AppData, s: Session, setId: string, today: string) => void; after?: (d: AppData, s: Session) => void }
export function run(a: Athlete, seed: string, weeks = 52, simple?: typeof baseline, hooks: Hooks = {}): Run {
  const d = emptyData(`${START}T00:00:00.000Z`); d.profile = { ...d.profile, kg: 75, days: [1, 3, 5], minutes: 55, ...a.profile }; a.setup?.(d);
  d.plan = makePlan({ profile: d.profile, lib: LIB, settings: d.settings, injuries: d.injuries, sessions: [], today: START, id: `sim-${seed}` });
  const b = new Body(a, 75, seed), rx = simple?.(b), out: Run = { data: d, missed: 0, sets: 0, fails: 0, risky: 0, gain: 0, violations: [], forecasts: { ours: 0, naive: 0, n: 0, within: 0 }, estErr: 0, weeks, trained: 0, stops: 0, repairs: 0, minutes: [], body: b }, mains = new Set<string>();
  for (let n = 0; n < weeks * 7; n++) {
    const today = addDays(START, n), at = `${today}T18:00:00.000Z`; b.sleep(); a.daily?.(d, n, today);
    const roll = rollBlock(d, LIB, today); if (roll) d.plan = renewPlan(roll);
    const ill = a.ill?.(n) ?? null, feel = a.feel?.(n, b.r); if (ill || feel) d.checkins.push({ id: today, day: today, at, feel: ill ? 'rough' : feel!, ...(ill ? { ill } : {}) });
    hooks.morning?.(d, today); if (trainingStop(d, today)) { out.stops++; continue; }
    const fix = repairWeek(d, LIB, today); if (fix) { d.events.push({ id: `r${fix.missed}`, at, day: today, type: 'repair', ref: fix.missed }); if (b.r() < (a.accepts ?? 0.7)) { Object.assign(d.plan!.moves, fix.moves); out.repairs++; } }
    const t = plannedFor(d, today); if (!t || !(a.adherence ? a.adherence(n, b.r) : b.r() < 0.92)) continue;
    const s0 = buildSession(d, LIB, today, t.id, at, { rx, ...(deloadSignals(d, today).length >= 2 ? { deload: true } : {}) }), s = s0.session; out.minutes.push(s0.minutes);
    check(d, s0.session.exercises, today, out, !!rx); let clock = Date.parse(at);
    for (const e of s.exercises) for (const x of e.rx?.forecast && !rx ? [e.rx] : []) d.forecasts.push({ id: `${s.id}:${e.id}`, day: today, sessionId: s.id, exerciseId: e.exerciseId, kg: x.sets.at(-1)!.kg ?? 0, reps: x.forecast!.reps, sd: x.forecast!.sd, naive: x.forecast!.naive });
    for (const e of s.exercises) {
      const ex = exOf(LIB, e.exerciseId), truth: { left: number }[] = []; if (e.role === 'main') mains.add(ex.id);
      const hurt = a.pain?.(n, ex, b.r) ?? 0; let k = 0;
      for (const set of e.sets) {
        clock += a.chaos && b.r() < 0.2 ? 1000 : (45 + (set.kind === 'warmup' ? 45 : e.restSec)) * 1000; set.done = true; set.doneAt = new Date(clock).toISOString();
        if (set.kind === 'warmup') { set.reps = set.target.reps; set.kg = set.target.kg; hooks.set?.(d, s, set.id, today); continue; }
        perform(b, ex, set, k++, truth, out, e); if (hurt) set.quality = 'pain';
        if (a.chaos && b.r() < 0.05) { set.kg = (set.kg ?? 0) * 10; set.quality = 'suspicious'; } hooks.set?.(d, s, set.id, today);
        if (hurt >= 3) break;
        if ((k === 1 || e.rx?.action === 'start') && !rx) { const adj = adjustRest(ex, set.target, { reps: set.reps, kg: set.kg, rir: set.rir, failed: set.failed }, e.repRange ?? [8, 12], d.settings, !!hurt, e.rx?.action === 'start'); if (adj && b.r() < 0.6) for (const y of e.sets) if (!y.done) y.target = { ...y.target, kg: adj.kg }; }
      }
      if (hurt) e.pain = { level: hurt as 1 | 2 | 3, at }; b.train(ex, truth);
    }
    const fin = closeSession(s, clock, Date.parse(at), { effort: clamp(Math.round(6 + b.whole * 20 + b.norm()), 3, 10) });
    records(d.sessions, fin, LIB, d.settings, 75); hooks.after?.(d, fin); d.sessions.push(fin); d.forecasts = d.forecasts.map((f) => (f.sessionId === fin.id ? settleForecasts([f], fin)[0] : f)); out.trained++;
  }
  for (const f of d.forecasts) if (f.actual != null) { out.forecasts.n++; out.forecasts.ours += Math.abs(f.actual - f.reps); out.forecasts.naive += Math.abs(f.actual - f.naive); if (Math.abs(f.actual - f.reps) <= f.sd * 1.3) out.forecasts.within++; }
  out.gain = mean([...mains].map((id) => b.gain.get(b.key(exOf(LIB, id))) ?? 0));
  const errs = [...mains].map((id) => { const ex = exOf(LIB, id); if (!usesLoad(ex)) return null; const e = estimate(d.sessions, ex, 75, 0, addDays(START, weeks * 7)); return e && e.n >= 5 ? e.e1rm / b.max(ex) - 1 : null; }).filter((x): x is number => x != null); out.estErr = mean(errs);
  return out;
}
function perform(b: Body, ex: Exercise, set: SetLog, k: number, truth: { left: number }[], out: Run, e: ExerciseLog) {
  const a = b.a, t = set.target, noise = 1 + b.norm() * (a.noise ?? 0.018); out.sets++; set.entry = 'accepted';
  if (t.sec != null || t.minutes != null || t.meters != null) { Object.assign(set, { sec: t.sec, minutes: t.minutes, meters: t.meters, kg: t.kg }); if (t.sec != null && t.sec > 75) out.missed++; truth.push({ left: 3 }); return; }
  let cap: number;
  if (usesLoad(ex)) { const m = b.max(ex) * noise; cap = ex.loading === 'assisted' ? trueReps(75 * 1.05 * (1 + (b.gain.get('pullup') ?? 0)), Math.max(10, 75 - (t.kg ?? 0))) : trueReps(m, t.kg ?? 1); }
  else { const id = ex.id; if (!b.reps.has(id)) b.reps.set(id, Math.max(3, (ex.repRange?.[1] ?? 12) * 0.8 / Math.max(1, ex.difficulty - 1))); cap = b.reps.get(id)! * (1 + (b.gain.get(b.key(ex)) ?? 0) * 2.5) * noise; }
  cap = Math.floor(cap * (1 - 0.055 * k * (150 / Math.max(75, e.restSec)) ** 0.5)); set.kg = t.kg;
  const want = t.reps ?? 8, open = t.repsMax != null || a.toFailure, stop = a.toFailure ? 0 : t.repsMax != null ? Math.max(0, (t.rir ?? 1) + Math.round(b.norm() * 0.5) + (a.says ? -a.says : 0)) : 0;
  const did = Math.max(0, open ? Math.max(Math.min(want, cap), cap - stop) : Math.min(want, cap)); set.reps = Math.min(did, t.repsMax ?? 60); const left = cap - set.reps;
  if (did < want) { set.failed = left <= 0; out.missed++; }
  if (left <= 0) { out.fails++; if (RISK.includes(ex.pattern) && ex.loading === 'barbell') out.risky++; }
  if (b.r() < (a.rates ?? 0.8)) { set.rir = clamp(Math.round(left + (a.says ?? 0) + b.norm() * 0.6), 0, 5); set.rirSource = 'rated'; }
  truth.push({ left });
}
/** Rules that may never be broken, checked against what was prescribed. */
function check(d: AppData, logs: ExerciseLog[], today: string, out: Run, base: boolean) {
  if (base) return; const bad = (m: string) => { if (out.violations.length < 20) out.violations.push(`${today} ${m}`); }, place = d.profile.places.find((p) => p.id === (d.away.find((x) => today >= x.from && today <= x.to)?.placeId ?? d.profile.placeId))!;
  for (const e of logs) {
    const ex = exOf(LIB, e.exerciseId), kg = e.rx!.sets[0]?.kg, last = exposures(d.sessions, ex.id).filter((x) => !x.session.suspicious).at(-1), hold = painHold(d.sessions, ex);
    if (kg != null && (!Number.isFinite(kg) || kg < 0)) bad(`${ex.id} load ${kg}`);
    if (kg != null && Math.abs(roundLoad(kg, ex, d.settings) - kg) > 1e-6) bad(`${ex.id} ${kg} cannot be loaded`);
    if (!ex.equipment.every((q) => place.equipment.includes(q) || q === 'mat' || q === 'plate')) bad(`${ex.id} needs missing equipment`);
    if (d.injuries.some((i) => i.status === 'active' && i.region === 'ankle') && (ex.stresses.includes('impact') || ex.pattern === 'jump')) bad(`${ex.id} is impact on a bad ankle`);
    if (last && kg != null && ex.loading !== 'assisted') { const was = Math.max(...last.sets.map((x) => (x.quality === 'suspicious' ? 0 : x.kg ?? 0))); if (hold && kg > hold.kg + 1e-6) bad(`${ex.id} rose after pain`); if (was > 0 && kg > was * (exposures(d.sessions, ex.id).filter((x) => !x.session.deload).length <= 3 || last.log.rx?.action === 'comeback' ? 1.35 : last.sets.some((x) => (x.reps ?? 0) >= (e.repRange?.[1] ?? 12) + 8) ? 1.2 : 1.1) + grid(ex, d.settings).step * 1.01 && !last.session.deload && e.rx!.action !== 'start') bad(`${ex.id} jumped ${was} to ${kg}`); }
    for (const x of e.rx!.sets) if (x.rir === 0 && ['squat', 'hinge', 'olympic', 'jump', 'horizontal_push'].includes(ex.pattern) && ex.loading === 'barbell') bad(`${ex.id} prescribed to failure`);
  }
}
export const weekOf = weekStart; export { nextPlanned };
