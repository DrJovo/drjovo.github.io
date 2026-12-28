import type { Active, Exercise, ExerciseLog, PainLevel, Session, SetLog, Settings, SwapReason } from '../domain/types';
import { roundLoad, usesLoad } from '../domain/units';
import { exOf, type Lib } from './lib';
import { slotMinutes } from './planner';
import { adjustRest } from './progress';
import { oddEntry } from './quality';

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const KEEP = 8;
/** Remembers the state before a change, then applies it to a copy. Nothing here reads the clock or the screen. */
function step(a: Active, now: number, f: (n: Active) => void, remember = true): Active {
  const n = copy(a); if (remember) { const { undo: _u, ...rest } = a; n.undo = [...a.undo, JSON.stringify(rest)].slice(-KEEP); } f(n); n.updatedAt = now; return n;
}
export const undo = (a: Active, now: number): Active => { const last = a.undo.at(-1); return last ? { ...(JSON.parse(last) as Active), undo: a.undo.slice(0, -1), updatedAt: now, ...(a.hardStop ? { hardStop: a.hardStop } : {}) } : a; };

export function startActive(session: Session, now: number, o: { drills?: string[]; dropped?: string[]; notes?: string[]; hardStop?: number } = {}): Active {
  return { session, at: 0, phase: o.drills?.length ? 'warmup' : 'set', startedMs: now, updatedAt: now, undo: [], ...(o.drills?.length ? { warmupDrills: o.drills } : {}), ...(o.dropped?.length ? { dropped: o.dropped } : {}), ...(o.notes?.length ? { notes: o.notes } : {}), ...(o.hardStop ? { hardStop: o.hardStop } : {}) };
}
const open = (e: ExerciseLog) => !e.skipped && e.sets.some((s) => !s.done);
export interface Now { log: ExerciseLog; set: SetLog; no: number; of: number; index: number }
/** The set in front of him, or null when everything is done. */
export function current(a: Active): Now | null {
  const log = a.session.exercises[a.at]; if (!log || !open(log)) return null;
  const set = log.sets.find((s) => !s.done)!, same = log.sets.filter((s) => s.kind === set.kind);
  return { log, set, no: same.indexOf(set) + 1, of: same.length, index: a.at };
}
/** After a set: the partner in a superset, the next set, then the next unfinished exercise. */
function nextIndex(a: Active): { at: number; rest: number } {
  const xs = a.session.exercises, cur = xs[a.at];
  if (cur?.group) { const mates = xs.map((e, i) => ({ e, i })).filter((x) => x.e.group === cur.group && open(x.e)), later = mates.find((m) => m.i > a.at); if (later) return { at: later.i, rest: 15 }; if (mates[0]) return { at: mates[0].i, rest: cur.restSec }; }
  if (cur && open(cur)) return { at: a.at, rest: cur.restSec };
  for (let k = 1; k <= xs.length; k++) { const i = (a.at + k) % xs.length; if (open(xs[i])) return { at: i, rest: Math.max(60, cur?.restSec ?? 60) }; }
  return { at: -1, rest: 0 };
}
/** Done. Uses what he typed, else what was planned. Effort stays unknown until he says otherwise. */
export function finishSet(a: Active, lib: Lib, st: Settings, now: number, o: { sec?: number; odd?: boolean; best?: number | null } = {}): Active {
  return step(a, now, (n) => {
    const c = current(n); if (!c) return; const { set, log } = c, ex = exOf(lib, log.exerciseId), d = n.draft ?? {}, t = set.target;
    const took = <K extends 'kg' | 'reps' | 'sec'>(k: K) => (k === 'sec' && o.sec != null ? o.sec : d[k] ?? t[k]);
    for (const k of ['kg', 'reps', 'sec'] as const) { const v = took(k); if (v != null) set[k] = v; }
    if (t.meters != null) set.meters = t.meters; if (t.minutes != null) set.minutes = t.minutes;
    const changed = (['kg', 'reps', 'sec'] as const).some((k) => took(k) != null && Math.abs((took(k) ?? 0) - (t[k] ?? 0)) > 1e-6);
    set.done = true; set.doneAt = new Date(now).toISOString(); set.entry = changed ? 'adjusted' : 'accepted'; set.rir = null;
    if (log.pain) set.quality = 'pain'; if (o.odd && oddEntry(set, ex, o.best ?? null)) set.quality = 'suspicious';
    if (set.kind === 'work' && t.reps != null && set.reps != null && log.repRange && set.reps < Math.min(t.reps, log.repRange[0])) set.failed = true;
    // A weight he changed carries over to the sets that were planned the same.
    if (set.kind === 'work' && set.kg != null && t.kg != null && Math.abs(set.kg - t.kg) > 1e-6 && set.quality !== 'suspicious') for (const s of log.sets) if (!s.done && s.kind === 'work' && Math.abs((s.target.kg ?? 0) - t.kg) < 1e-6) s.target.kg = set.kg;
    delete n.draft; delete n.holdFrom; delete n.offer; delete n.rate;
    if (set.kind === 'work' && !['cardio', 'intervals'].includes(ex.measurement) && log.role !== 'mobility') n.rate = set.id;
    offer(n, log, set, ex, st);
    const nx = nextIndex(n), same = nx.at >= 0 && n.session.exercises[nx.at] === log, first = log.sets.find((s) => s.done && s.kind === 'work')?.doneAt, k = log.sets.filter((s) => s.done && s.kind === 'work').length; n.at = nx.at; n.phase = 'rest'; n.restFrom = now;
    n.restUntil = log.every && same && first ? Math.max(now + 5000, Date.parse(first) - 25000 + k * log.every * 1000) : now + (nx.at < 0 ? 0 : set.kind === 'warmup' ? 40 : nx.rest) * 1000;
  });
}
function offer(n: Active, log: ExerciseLog, set: SetLog, ex: Exercise, st: Settings) {
  delete n.offer; const left = log.sets.filter((s) => !s.done && s.kind === 'work'); if (set.kind !== 'work' || !left.length || set.quality !== 'normal') return;
  const r = adjustRest(ex, set.target, set, log.repRange ?? [6, 12], st, !!log.pain, log.rx?.action === 'start'); if (r && left.some((s) => Math.abs((s.target.kg ?? 0) - r.kg) > 1e-6)) n.offer = r;
}
export function rate(a: Active, lib: Lib, st: Settings, rir: number, now: number): Active {
  return step(a, now, (n) => { for (const log of n.session.exercises) { const s = log.sets.find((x) => x.id === n.rate); if (s) { s.rir = rir; s.rirSource = 'rated'; offer(n, log, s, exOf(lib, log.exerciseId), st); } } }, false);
}
export const takeOffer = (a: Active, now: number) => step(a, now, (n) => { const id = n.rate; const log = n.session.exercises.find((e) => e.sets.some((s) => s.id === id)) ?? n.session.exercises[n.at]; for (const s of log.sets) if (!s.done && s.kind === 'work') s.target.kg = n.offer!.kg; delete n.offer; });
export const setDraft = (a: Active, d: NonNullable<Active['draft']>, now: number) => step(a, now, (n) => { n.draft = { ...n.draft, ...d }; }, false);
export const goNow = (a: Active, now: number) => step(a, now, (n) => { n.phase = 'set'; delete n.restUntil; delete n.restFrom; }, false);
export const moreRest = (a: Active, now: number, sec = 30) => step(a, now, (n) => { n.restUntil = Math.max(now, n.restUntil ?? now) + sec * 1000; }, false);
export const startHold = (a: Active, now: number) => step(a, now, (n) => { n.holdFrom = now; n.phase = 'set'; }, false);
export const jump = (a: Active, i: number, now: number) => step(a, now, (n) => { n.at = i; n.phase = 'set'; const e = n.session.exercises[i]; delete e.skipped; delete n.draft; delete n.holdFrom; });
const settle = (n: Active) => { if (!current(n)) { const x = nextIndex(n); n.at = x.at; } delete n.draft; delete n.holdFrom; if (n.at < 0) n.phase = 'rest'; };
export const skipExercise = (a: Active, i: number, now: number) => step(a, now, (n) => { n.session.exercises[i].skipped = true; settle(n); });
export const addSet = (a: Active, i: number, now: number) => step(a, now, (n) => { const e = n.session.exercises[i], l = e.sets.filter((s) => s.kind === 'work').at(-1); if (l) { const { repsMax: _r, open: _o, ...target } = l.target; e.sets.push({ id: `${e.id}:x${e.sets.length}`, kind: 'work', target, done: false, rir: null, quality: 'normal' }); if (n.at < 0) { n.at = i; n.phase = 'set'; } } });
export const dropSet = (a: Active, i: number, now: number) => step(a, now, (n) => { const e = n.session.exercises[i], k = e.sets.map((s) => !s.done && s.kind === 'work').lastIndexOf(true); if (k >= 0) e.sets.splice(k, 1); settle(n); });
export const skipWarmups = (a: Active, now: number) => step(a, now, (n) => { const e = n.session.exercises[n.at]; e.sets = e.sets.filter((s) => s.done || s.kind === 'work'); });
export const later = (a: Active, i: number, now: number) => step(a, now, (n) => { const [e] = n.session.exercises.splice(i, 1); delete e.group; n.session.exercises.push(e); n.at = Math.min(i, n.session.exercises.length - 1); settle(n); });
export const addExercise = (a: Active, log: ExerciseLog, now: number) => step(a, now, (n) => { n.session.exercises.splice(n.at < 0 ? n.session.exercises.length : n.at + 1, 0, log); if (n.at < 0) { n.at = n.session.exercises.length - 1; n.phase = 'set'; } });
export const note = (a: Active, i: number, text: string, now: number) => step(a, now, (n) => { n.session.exercises[i].note = text || undefined; });
/** Work already done stays with the old exercise. The rest of the slot goes to the new one. */
export function swap(a: Active, i: number, log: ExerciseLog, reason: SwapReason, now: number): Active {
  return step(a, now, (n) => {
    const old = n.session.exercises[i], did = old.sets.filter((s) => s.done && s.kind === 'work').length, fresh: ExerciseLog = { ...log, swappedFrom: old.exerciseId, swapReason: reason, ...(old.group ? { group: old.group } : {}) };
    if (did) { old.sets = old.sets.filter((s) => s.done); const extra = fresh.sets.filter((s) => s.kind === 'work').length - did; let drop = fresh.sets.filter((s) => s.kind === 'work').length - Math.max(1, extra); fresh.sets = fresh.sets.filter((s) => s.kind !== 'work' || drop-- <= 0); n.session.exercises.splice(i + 1, 0, fresh); n.at = i + 1; } else { n.session.exercises[i] = fresh; n.at = i; }
    n.phase = 'set'; delete n.draft; delete n.holdFrom; delete n.offer;
  });
}
/** Pain stops any increase at once. Sharp pain ends the exercise for the day. */
export function hurt(a: Active, i: number, level: PainLevel, region: string | undefined, lib: Lib, st: Settings, now: number): Active {
  return step(a, now, (n) => {
    const e = n.session.exercises[i], ex = exOf(lib, e.exerciseId); e.pain = { level, ...(region ? { region } : {}), at: new Date(now).toISOString() }; delete n.offer; delete n.draft;
    for (const s of e.sets) { if (s.done && s.kind === 'work' && s === e.sets.filter((x) => x.done).at(-1)) s.quality = 'pain'; if (!s.done) { delete s.target.repsMax; delete s.target.open; s.target.rir = 4; if (usesLoad(ex) && s.target.kg != null) s.target.kg = roundLoad(ex.loading === 'assisted' ? s.target.kg * 1.2 : s.target.kg * (level === 1 ? 0.85 : 0.7), ex, st, ex.loading === 'assisted' ? 'up' : 'down'); } }
    if (level === 3) { e.skipped = true; settle(n); }
  });
}
export const correct = (a: Active, setId: string, p: Partial<Pick<SetLog, 'kg' | 'reps' | 'sec' | 'rir'>>, now: number) => step(a, now, (n) => { for (const e of n.session.exercises) for (const s of e.sets) if (s.id === setId) { Object.assign(s, p); s.entry = 'typed'; if (p.rir != null) s.rirSource = 'rated'; if (s.quality === 'suspicious') s.quality = 'normal'; if (p.reps != null) { if (e.repRange && s.target.reps != null && p.reps < Math.min(s.target.reps, e.repRange[0])) s.failed = true; else delete s.failed; } } });
export const endWarmup = (a: Active, now: number) => step(a, now, (n) => { n.phase = 'set'; });

/** Minutes of work left if he carries on as planned. */
export function minutesLeft(a: Active, lib: Lib, k = 1): number {
  return k * a.session.exercises.reduce((t, e, i) => { if (!open(e)) return t; const work = e.sets.filter((s) => !s.done && s.kind === 'work').length, started = e.sets.some((s) => s.done); return t + slotMinutes(work, e.restSec, started || i === a.at ? 'accessory' : e.role, exOf(lib, e.exerciseId)); }, 0);
}
/** Hard stop: cuts the least valuable sets and exercises until the rest fits. Main lifts go last. */
export function fitTo(a: Active, lib: Lib, leaveAt: number, now: number, k = 1): { active: Active; dropped: string[] } {
  const dropped: string[] = [], rank: Record<string, number> = { mobility: 0, core: 1, accessory: 2, conditioning: 3, secondary: 4, skill: 5, power: 5, rehab: 6, main: 7 };
  const active = step(a, now, (n) => {
    n.hardStop = leaveAt; const room = () => (leaveAt - now) / 60000 - 2;
    for (let g = 0; g < 60 && minutesLeft(n, lib, k) > room(); g++) {
      const c = n.session.exercises.map((e, i) => ({ e, i })).filter((x) => open(x.e)).sort((x, y) => (x.i === n.at ? 1 : 0) - (y.i === n.at ? 1 : 0) || rank[x.e.role] - rank[y.e.role] || y.i - x.i)[0]; if (!c) break;
      const todo = c.e.sets.filter((s) => !s.done && s.kind === 'work').length;
      if (todo > 2 || (c.i === n.at && todo > 1)) { c.e.sets.splice(c.e.sets.map((s) => !s.done && s.kind === 'work').lastIndexOf(true), 1); } else if (c.i === n.at) break; else { c.e.skipped = true; dropped.push(exOf(lib, c.e.exerciseId).name); }
    }
    n.dropped = [...(n.dropped ?? []), ...dropped]; settle(n);
  });
  return { active, dropped };
}
