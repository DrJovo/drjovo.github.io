import type { AppData, Commitment } from '../domain/types';
import { diffDays, median, weekStart } from '../domain/util';
import { exposures, usable } from './lib';

/** Tests that count as a set of the exercise itself. */
export const MARK_OF: Record<string, string> = { 'pull-up': 'max-pullups', 'push-up': 'max-pushups', plank: 'plank-hold', 'dead-hang': 'dead-hang-test', 'wall-sit': 'wall-sit-test' };

/** A test is worth repeating after seven weeks. Sooner mostly measures the day. */
export const RETEST = 49;
export interface Track { now: number | null; start: number | null; perWeek: number | null; need: number | null; weeksLeft: number; at: [number, number] | null; odds: 'done' | 'likely' | 'close' | 'unlikely' | 'unknown'; points: { day: string; v: number }[] }
/** Middle slope of all pairs of points, so one odd day cannot bend the line. */
export function slope(p: { day: string; v: number }[]): number | null { const s: number[] = []; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) { const w = diffDays(p[j].day, p[i].day) / 7; if (w >= 0.9) s.push((p[j].v - p[i].v) / w); } return s.length >= 2 ? median(s) : null; }
export function series(d: AppData, c: Pick<Commitment, 'metric' | 'exerciseId' | 'markId'>, today: string): { day: string; v: number }[] {
  if (c.metric === 'mark') return d.marks.filter((m) => m.markId === c.markId && m.day <= today).sort((a, b) => (a.day < b.day ? -1 : 1)).map((m) => ({ day: m.day, v: m.value }));
  if (c.metric === 'sessions') { const w = new Map<string, number>(); for (const s of d.sessions) if (s.day <= today && !s.suspicious) w.set(weekStart(s.day), (w.get(weekStart(s.day)) ?? 0) + 1); return [...w].map(([day, v]) => ({ day, v })); }
  const tests = c.metric === 'reps' ? d.marks.filter((m) => m.markId === MARK_OF[c.exerciseId ?? ''] && m.day <= today).map((m) => ({ day: m.day, v: m.value })) : [];
  return [...tests, ...usable(exposures(d.sessions, c.exerciseId ?? '')).filter((x) => x.day <= today).map((x) => ({ day: x.day, v: Math.max(0, ...x.sets.filter((s) => s.quality === 'normal').map((s) => (c.metric === 'reps' ? s.reps ?? s.sec ?? 0 : (s.reps ?? 0) >= 1 ? s.kg ?? 0 : 0))) }))].filter((x) => x.v > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
}
/** Where he is, the pace needed and what the current pace leads to. Growth slows, so the range leans low. */
export function track(d: AppData, c: Commitment, today: string): Track {
  const all = series(d, c, today), points = all.filter((p) => diffDays(today, p.day) <= 84), left = Math.max(0, diffDays(c.by, today) / 7);
  const best = points.length ? Math.max(...points.slice(-4).map((p) => p.v)) : null, now = c.metric === 'mark' ? points.at(-1)?.v ?? all.at(-1)?.v ?? null : best, ever = all.length ? Math.max(...all.map((p) => p.v)) : null;
  const k = slope(points.slice(-10)), need = now == null || left <= 0 ? null : (c.value - now) / left;
  const at: [number, number] | null = now != null && k != null && points.length >= 4 ? [now + Math.min(k, k * 0.5) * left, now + Math.max(k, k * 1.15) * left] : null;
  const odds = ever != null && ever >= c.value ? 'done' : !at ? 'unknown' : at[0] >= c.value ? 'likely' : at[1] >= c.value ? 'close' : 'unlikely';
  return { now, start: all[0]?.v ?? null, perWeek: k, need, weeksLeft: left, at, odds, points };
}
/** What if he did it this often? Takes what one session has brought lately and repeats it. Simple on purpose, so the range is wide. */
export function whatIf(t: Track, goal: number, perWeek: number): [number, number] | null {
  const p = t.points; if (t.now == null || t.perWeek == null || t.perWeek <= 0 || p.length < 4 || t.now >= goal) return null; const weeks = diffDays(p.at(-1)!.day, p[0].day) / 7, often = weeks > 0 ? (p.length - 1) / weeks : 0; if (often <= 0) return null;
  const each = t.perWeek / often, need = (goal - t.now) / (each * perWeek); return need > 104 ? null : [need, need * 2];
}
