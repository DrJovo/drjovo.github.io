import type { AppData } from '../domain/types';
import { addDays, diffDays, mean, sum, weekStart } from '../domain/util';
import { toUnit, usesLoad } from '../domain/units';
import { slope } from './commit';
import { exOf, exposures, usable, type Lib } from './lib';
import { doneSets } from './quality';
import { estimate, oneRm } from './strength';

export interface Trend { id: string; name: string; group: string; points: { day: string; v: number }[]; perMonth: number; state: 'up' | 'flat' | 'down'; weeks: number }
const GROUP: [string, RegExp][] = [['Squat', /^(squat|lunge)$/], ['Hinge', /^(hinge|hip_extension)$/], ['Push', /_push$/], ['Pull', /_pull$/]];
/** How each lift has moved over twelve weeks. Under four sessions there is no trend, so none is claimed. */
export function strengthPoints(d: AppData, lib: Lib, id: string): { day: string; v: number }[] {
  const load = usesLoad(exOf(lib, id)); return usable(exposures(d.sessions, id)).filter((x) => !x.log.pain).map((x) => ({ day: x.day, v: Math.max(0, ...x.sets.filter((q) => q.quality === 'normal').map((q) => (load ? (q.kg && q.reps ? oneRm(q.kg, q.reps + Math.min(3, q.rirSource === 'rated' ? q.rir ?? 1 : 1)) : 0) : q.reps ?? q.sec ?? 0))) })).filter((p) => p.v > 0);
}
/** How sure the strength estimate is, session by session. Only for lifts with a weight. */
export function strengthBand(d: AppData, lib: Lib, id: string, days: string[]): { day: string; lo: number; hi: number }[] {
  const ex = exOf(lib, id); if (!usesLoad(ex) || ex.loading === 'assisted' || ex.loading === 'bodyweight_plus') return []; const body = d.profile.kg ?? 72;
  return days.flatMap((day) => { const e = estimate(d.sessions.filter((s) => s.day <= day), ex, body, 0, day); return e && e.n >= 2 ? [{ day, lo: e.e1rm * Math.exp(-e.sd), hi: e.e1rm * Math.exp(e.sd) }] : []; });
}
export function trends(d: AppData, lib: Lib, today: string): Trend[] {
  const from = addDays(today, -84), ids = [...new Set(d.sessions.filter((s) => s.day >= from).flatMap((s) => s.exercises.map((e) => e.exerciseId)))], out: Trend[] = [];
  for (const id of ids) {
    const ex = exOf(lib, id), g = GROUP.find(([, r]) => r.test(ex.pattern))?.[0]; if (!g || ex.loading === 'assisted') continue;
    const points = strengthPoints(d, lib, id).filter((x) => x.day >= from);
    if (points.length < 4 || diffDays(points.at(-1)!.day, points[0].day) < 14) continue; const k = slope(points); if (k == null) continue; const m = (k * 4.3) / mean(points.map((p) => p.v)), last3 = points.slice(-4), stuck = Math.max(...last3.map((p) => p.v)) <= Math.max(...points.slice(0, -3).map((p) => p.v)) * 1.005;
    out.push({ id, name: ex.name, group: g, points, perMonth: m, state: m > 0.01 && !(stuck && points.length >= 6) ? 'up' : m < -0.02 ? 'down' : 'flat', weeks: Math.round(diffDays(today, points[Math.max(0, points.length - 4)].day) / 7) });
  }
  return out.sort((a, b) => b.points.length - a.points.length);
}
/** What a lift did over the last month, or since the first session when there is less. The same two numbers as the rows under the chart. */
function since(d: AppData, lib: Lib, t: Trend, today: string): { from: number; to: number; text: string } {
  const month = thenNow(t, t.points, today).find((x) => x.label === 'A month ago'), a = month ? t.points.find((p) => p.v === month.v)! : t.points[0], b = t.points.at(-1)!, u = d.settings.units, load = usesLoad(exOf(lib, t.id)), n = (v: number) => Math.round(load ? toUnit(v, u) : v), w = Math.max(2, Math.round(diffDays(b.day, a.day) / 7));
  return { from: n(a.v), to: n(b.v), text: `from about ${n(a.v)} to ${n(b.v)} ${load ? `${u} estimated for one rep` : t.points.length && exOf(lib, t.id).measurement === 'hold' ? 's' : 'reps'} in ${w} weeks` };
}
/** Progress opens with a sentence, and the charts back it up. */
export function verdict(d: AppData, lib: Lib, today: string): { title: string; detail: string; id?: string } {
  const t = trends(d, lib, today), by = (st: Trend['state']) => [...new Set(t.filter((x) => x.state === st).map((x) => x.group))], up = by('up'), slow = t.filter((x) => x.state !== 'up' && !up.includes(x.group)), recent = d.sessions.filter((s) => s.day > addDays(today, -28) && !s.suspicious).length;
  if (!d.sessions.length) return { title: 'Nothing here yet', detail: 'After your first session this page starts to fill up.' };
  if (!recent) return { title: 'Quiet month', detail: 'No sessions in four weeks. What you built before is still in the list below.' };
  if (!t.length) return { title: 'Too early to call', detail: `${recent} ${recent === 1 ? 'session' : 'sessions'} in four weeks. A trend needs the same lift four times over two weeks.` };
  const names = up.map((g, i) => (i ? g.toLowerCase() : g)), join = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0], gains = t.filter((x) => x.state === 'up').map((x) => ({ x, ...since(d, lib, x, today) })).filter((g) => g.to > g.from).sort((a, b) => b.to / b.from - a.to / a.from), best = gains[0], s = slow[0];
  return { ...(best ? { id: best.x.id } : {}), title: up.length ? `${join} ${up.length > 1 ? 'are' : 'is'} moving` : 'Holding, not climbing', detail: [best ? `${best.x.name}: ${best.text}.` : '', s ? `${s.name} has been ${s.state === 'down' ? 'slipping' : 'flat'} for ${Math.max(2, s.weeks)} weeks.` : ''].filter(Boolean).join(' ') || `${recent} sessions in four weeks.` };
}
export function weeks(d: AppData, today: string, n = 12): { start: string; sessions: number; sets: number }[] { return Array.from({ length: n }, (_, i) => { const start = addDays(weekStart(today), -7 * (n - 1 - i)), s = d.sessions.filter((x) => x.day >= start && x.day < addDays(start, 7)); return { start, sessions: new Set(s.map((x) => x.id)).size, sets: sum(s.map((x) => doneSets(x).length)) }; }); }
/** Weeks in a row in which he did at least his own minimum. Injury, illness and planned time off do not break it. */
export function keptWeeks(d: AppData, today: string): number { let n = 0; for (let k = 1; k <= 104; k++) { const start = addDays(weekStart(today), -7 * k), end = addDays(start, 7), c = d.sessions.filter((s) => s.day >= start && s.day < end).length, off = d.away.some((a) => a.from < end && a.to >= start) || d.checkins.some((x) => x.ill && x.day >= start && x.day < end); if (c >= d.profile.weekMin) n++; else if (!off) break; } return n; }
/** The same lift now and earlier, matched to the nearest session within three weeks. */
export function thenNow(t: Trend | undefined, all: { day: string; v: number }[], today: string): { label: string; v: number }[] { if (!t || !all.length) return []; const out: { label: string; v: number }[] = []; for (const [label, ago] of [['A year ago', 365], ['Three months ago', 91], ['A month ago', 30]] as const) { const p = all.filter((x) => Math.abs(diffDays(today, x.day) - ago) <= (ago > 60 ? 21 : 10)).sort((a, b) => Math.abs(diffDays(today, a.day) - ago) - Math.abs(diffDays(today, b.day) - ago))[0]; if (p) out.push({ label, v: p.v }); } return [...out, { label: 'Now', v: all.at(-1)!.v }]; }
