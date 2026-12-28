import type { AppData, Away, DayTemplate, Plan, Session } from '../domain/types';
import { addDays, diffDays, weekStart } from '../domain/util';
import { exOf, type Lib } from './lib';

export const awayOn = (away: Away[], day: string): Away | null => away.find((a) => day >= a.from && day <= a.to) ?? null;
export const templateById = (plan: Plan, id: string | null | undefined): DayTemplate | null => plan.templates.find((t) => t.id === id) ?? null;
/** What the plan holds for a day, after moves and time away. */
export function plannedFor(data: Pick<AppData, 'plan' | 'away'>, day: string): DayTemplate | null {
  const p = data.plan; if (!p || day < p.startDay) return null;
  const a = awayOn(data.away, day); if (a && (a.kind === 'sick' || (a.kind === 'away' && !a.placeId) || a.kind === 'event')) return null;
  if (day in p.moves) return templateById(p, p.moves[day]);
  return templateById(p, p.week[new Date(`${day}T00:00:00Z`).getUTCDay()]);
}
export const sessionsOn = (sessions: Session[], day: string) => sessions.filter((s) => s.day === day);
export const didTrain = (sessions: Session[], day: string) => sessions.some((s) => s.day === day && (s.status === 'done' || s.exercises.some((e) => e.sets.some((x) => x.done && x.kind === 'work'))));
export const hardLegs = (t: DayTemplate | null, lib: Lib) => !!t?.slots.some((s) => s.role === 'main' && ['squat', 'hinge', 'lunge'].includes(exOf(lib, s.exerciseId).pattern));

export interface WeekDay { day: string; template: DayTemplate | null; done: Session[]; missed: boolean; away: Away | null }
export function weekView(data: AppData, today: string, start = weekStart(today)): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => { const day = addDays(start, i), template = plannedFor(data, day), done = sessionsOn(data.sessions, day); return { day, template, done, missed: !!template && !done.length && day < today, away: awayOn(data.away, day) }; });
}
/** The next planned day from today on, looking two weeks ahead. */
export function nextPlanned(data: AppData, from: string): { day: string; template: DayTemplate } | null { for (let i = 0; i < 14; i++) { const day = addDays(from, i), template = plannedFor(data, day); if (template && !didTrain(data.sessions, day)) return { day, template }; } return null; }

export interface Repair { missed: string; name: string; to: string | null; reason: string; moves: Record<string, string | null> }
/** One fix for the first missed day of this week: move it to a free day, or let it go. Never two hard leg days in a row. */
export function repairWeek(data: AppData, lib: Lib, today: string): Repair | null {
  const plan = data.plan; if (!plan) return null;
  const week = weekView(data, today), handled = (d: string) => data.events.some((e) => e.type === 'repair' && e.ref === d);
  const miss = week.find((d) => d.missed && !handled(d.day) && !week.some((w) => w.done.some((s) => s.templateId === d.template!.id))); if (!miss) return null;
  const t = miss.template!, legs = hardLegs(t, lib), on = (d: string) => plannedFor(data, d), legsOn = (d: string) => hardLegs(on(d), lib) || data.sessions.some((s) => s.day === d && s.templateId && hardLegs(templateById(plan, s.templateId), lib));
  for (const w of week) {
    if (w.day < today || w.template || w.done.length || w.away) continue;
    if (legs && (legsOn(addDays(w.day, -1)) || legsOn(addDays(w.day, 1)))) continue;
    const run = [-3, -2, -1].filter((k) => didTrain(data.sessions, addDays(w.day, k)) || (addDays(w.day, k) >= today && on(addDays(w.day, k)))).length; if (run >= 3) continue;
    return { missed: miss.day, name: t.name, to: w.day, reason: legs ? 'It leaves a day between hard leg sessions.' : 'It is the next free day.', moves: { [miss.day]: null, [w.day]: t.id } };
  }
  return { missed: miss.day, name: t.name, to: null, reason: legs ? 'Every free day would put two hard leg sessions back to back.' : 'There is no free day left that keeps your rest.', moves: { [miss.day]: null } };
}
export const daysSince = (sessions: Session[], today: string): number | null => { const l = sessions.filter((s) => s.day <= today).at(-1); return l ? diffDays(today, l.day) : null; };
