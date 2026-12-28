import type { AppData, Exercise, Forecast, Prescription, Session, SetLog, Settings } from '../domain/types';
import { addDays, by } from '../domain/util';
import { showAmount, showLoad, usesLoad } from '../domain/units';
import { exOf, exposures, usable, type Lib } from './lib';
import { blockOver, makePlan, type PlanInput } from './planner';
import { doneSets, impossiblePace } from './quality';
import { rxCtx } from './session';
import { prescribe, stalled } from './progress';
import { feltKg, oneRm } from './strength';

/** Closes a session: measures time, marks impossible pace and keeps only what happened. */
export function closeSession(s: Session, endMs: number, startMs: number, o: { effort?: number; note?: string } = {}): Session {
  const work = doneSets(s).length, planned = s.exercises.flatMap((e) => (e.skipped ? [] : e.sets.filter((x) => x.kind === 'work'))).length;
  const last = Math.max(startMs, ...doneSets(s).map((x) => (x.doneAt ? Date.parse(x.doneAt) : 0))), end = endMs - last > 45 * 60000 ? last + 120000 : endMs, minutes = Math.max(1, Math.round((end - startMs) / 60000));
  const out: Session = { ...s, status: work >= planned * 0.8 || s.format === 'first' ? 'done' : 'partial', finishedAt: new Date(end).toISOString(), minutes, ...(o.effort ? { effort: o.effort } : {}), ...(o.note ? { note: o.note } : {}) };
  if (impossiblePace(work, minutes)) out.suspicious = true; else delete out.suspicious;
  return out;
}
export function settleForecasts(fs: Forecast[], s: Session): Forecast[] {
  return fs.filter((f) => f.sessionId === s.id).map((f) => { const e = s.exercises.find((x) => x.exerciseId === f.exerciseId), last = e?.sets.filter((x) => x.kind === 'work').at(-1); return last?.done && last.reps != null && Math.abs((last.kg ?? 0) - f.kg) < 1e-6 && !s.suspicious && last.quality === 'normal' ? { ...f, actual: last.reps } : f; });
}

export interface Record_ { exerciseId: string; kind: 'load' | 'reps' | 'strength' | 'time' | 'volume'; text: string; set: SetLog; was?: string; wasDay?: string; weight: number }
const good = (x: SetLog) => x.quality === 'normal' || x.quality === 'technique';
/** Personal bests set in a session, compared with everything before it. A first session sets no record: there is nothing to beat. */
export function records(before: Session[], s: Session, lib: Lib, st: Settings, body: number): Record_[] {
  if (s.suspicious) return []; const out: Record_[] = [];
  for (const e of s.exercises) {
    const ex = exOf(lib, e.exerciseId), now = e.sets.filter((x) => x.done && x.kind === 'work' && good(x)), past = usable(exposures(before.filter((b) => b.id !== s.id), ex.id)).flatMap((x) => x.sets.filter(good).map((set) => ({ set, day: x.day }))); if (!now.length || past.length < 2) continue;
    const u = st.units, w = { main: 3, secondary: 2 }[e.role as string] ?? 1;
    if (usesLoad(ex) && ex.loading !== 'assisted') {
      const top = [...now].sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0], pTop = [...past].sort((a, b) => (b.set.kg ?? 0) - (a.set.kg ?? 0) || (b.set.reps ?? 0) - (a.set.reps ?? 0))[0];
      if ((top.kg ?? 0) > (pTop.set.kg ?? 0) + 1e-6) { out.push({ exerciseId: ex.id, kind: 'load', set: top, text: `${showLoad(top.kg!, u, ex)} for ${top.reps}`, was: showAmount(pTop.set, ex, u), wasDay: pTop.day, weight: w + 2 }); continue; }
      const same = now.map((x) => ({ x, p: past.filter((q) => Math.abs((q.set.kg ?? 0) - (x.kg ?? 0)) < 1e-6).sort((a, b) => (b.set.reps ?? 0) - (a.set.reps ?? 0))[0] })).filter((q) => q.p && (q.x.reps ?? 0) > (q.p.set.reps ?? 0)).sort(by((q) => -(q.x.kg ?? 0)))[0];
      if (same) { out.push({ exerciseId: ex.id, kind: 'reps', set: same.x, text: `${showAmount(same.x, ex, u)}, most reps at that weight`, was: showAmount(same.p.set, ex, u), wasDay: same.p.day, weight: w + 1 }); continue; }
      const e1 = (x: SetLog) => oneRm(feltKg(ex, x.kg ?? 0, body), x.reps ?? 0), a = [...now].sort(by((x) => -e1(x)))[0], b = Math.max(...past.map((q) => e1(q.set)));
      if (e1(a) > b * 1.01) out.push({ exerciseId: ex.id, kind: 'strength', set: a, text: `best estimated strength, ${showAmount(a, ex, u)}`, weight: w });
    } else {
      const v = (x: SetLog) => x.reps ?? x.sec ?? 0, a = [...now].sort(by((x) => -v(x)))[0], b = [...past].sort(by((q) => -v(q.set)))[0];
      if (ex.loading !== 'assisted' && v(a) > v(b.set) && (a.kg ?? 0) >= (b.set.kg ?? 0)) out.push({ exerciseId: ex.id, kind: a.reps != null ? 'reps' : 'time', set: a, text: `${showAmount(a, ex, u)} in one set`, was: showAmount(b.set, ex, u), wasDay: b.day, weight: w + (a.reps != null ? 1 : 0) });
    }
  }
  return out.sort((a, b) => b.weight - a.weight || (a.exerciseId < b.exerciseId ? -1 : 1));
}
export interface NextTime { ex: Exercise; rx: Prescription; from?: number; to?: number }
/** What each exercise does next time, most meaningful first: changes in weight, then holds with a reason, then reps. */
export function nextTime(d: AppData, lib: Lib, s: Session): NextTime[] {
  const ctx = rxCtx({ ...d, sessions: [...d.sessions.filter((x) => x.id !== s.id), s] }, lib, addDays(s.day, 5)), rank: Record<string, number> = { 'pain-hold': 6, 'load-up': 5, ease: 4, 'harder-variant': 3, hold: 2, 'reps-up': 1 };
  return s.exercises.filter((e) => e.sets.some((x) => x.done && x.kind === 'work') && !['conditioning', 'mobility'].includes(e.role)).map((e) => {
    const ex = exOf(lib, e.exerciseId), rx = prescribe(ex, { role: e.role, sets: Math.max(1, e.sets.filter((x) => x.kind === 'work').length), repRange: e.repRange ?? ex.repRange ?? [8, 12], restSec: e.restSec }, ctx);
    return { ex, rx, from: e.sets.filter((x) => x.done && x.kind === 'work').at(-1)?.kg, to: rx.sets[0]?.kg, r: (rank[rx.action] ?? 0) + (e.role === 'main' ? 0.5 : 0) };
  }).sort((a, b) => b.r - a.r).map(({ ex, rx, from, to }) => ({ ex, rx, from, to }));
}
/** When a block is over, the next one keeps the anchor lifts that still move and rotates the rest. */
export function rollBlock(d: AppData, lib: Lib, today: string): PlanInput | null {
  return d.plan && blockOver(d.plan, today) ? { profile: d.profile, lib, settings: d.settings, injuries: d.injuries, sessions: d.sessions, today, keep: { ...d.plan, anchors: d.plan.anchors.filter((id) => !stalled(d.sessions, exOf(lib, id))) }, avoid: d.plan.anchors.filter((id) => stalled(d.sessions, exOf(lib, id))), id: d.plan.id } : null;
}
export const renewPlan = (i: PlanInput) => makePlan(i);
