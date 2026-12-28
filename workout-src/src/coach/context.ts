import type { AppData, Exercise, Prescription, Session, SetLog } from '../domain/types';
import { addDays, diffDays, weekStart } from '../domain/util';
import { showAmount, showLoad } from '../domain/units';
import { exOf, exposures, usable, type Exposure, type Lib } from '../engine/lib';
import { prescribe } from '../engine/progress';
import { rxCtx } from '../engine/session';
import { layoff } from '../engine/progress';
import { nextPlanned, plannedFor, weekView } from '../engine/week';
import { isDeloadWeek } from '../engine/planner';
import { earnedRest } from '../engine/session';

export interface Lift { ex: Exercise; rx: Prescription; last: Exposure | null; hist: Exposure[]; role: string }
export interface Ctx {
  d: AppData; lib: Lib; today: string; hour: number; sessions: Session[]; last: Session | null; gap: number | null; week: Session[]; weekStart: string; perWeek: number[];
  template: ReturnType<typeof plannedFor>; trained: boolean; lifts: Lift[]; next: ReturnType<typeof nextPlanned>; deload: boolean;
  amt: (s: SetLog, ex: Exercise) => string; load: (kg: number, ex: Exercise) => string; top: (x: Exposure) => SetLog; days: ReturnType<typeof weekView>;
}
/** The set that says most about a session: heaviest, then most reps. */
export const topSet = (x: Exposure): SetLog => [...x.sets].sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0) || (b.reps ?? b.sec ?? 0) - (a.reps ?? a.sec ?? 0))[0];
export function context(d: AppData, lib: Lib, today: string, hour = 12): Ctx {
  const sessions = d.sessions.filter((s) => s.day <= today && !s.suspicious), last = sessions.at(-1) ?? null, ws = weekStart(today), week = sessions.filter((s) => s.day >= ws && s.kind !== 'activity');
  const template = plannedFor(d, today), trained = sessions.some((s) => s.day === today && s.kind !== 'activity'), u = d.settings.units, deload = !!d.plan && isDeloadWeek(d.plan, today) && earnedRest(d, today);
  const rc = rxCtx(d, lib, today, { deload }), lifts: Lift[] = [];
  if (template && !trained) for (const s of template.slots.filter((x) => x.role === 'main' || x.role === 'secondary').slice(0, 4)) { const ex = exOf(lib, s.exerciseId), hist = usable(exposures(d.sessions, ex.id)); lifts.push({ ex, rx: prescribe(ex, s, rc), last: hist.at(-1) ?? null, hist, role: s.role }); }
  const perWeek = Array.from({ length: 12 }, (_, i) => { const from = addDays(ws, -7 * (i + 1)); return sessions.filter((s) => s.day >= from && s.day < addDays(from, 7) && s.kind !== 'activity').length; });
  return { d, lib, today, hour, sessions, last, gap: last ? diffDays(today, last.day) : null, week, weekStart: ws, perWeek, template, trained, lifts, next: nextPlanned(d, trained || !template ? addDays(today, 1) : today), deload, amt: (x, ex) => showAmount(x, ex, u), load: (kg, ex) => showLoad(kg, u, ex), top: topSet, days: weekView(d, today) };
}
export { layoff };
