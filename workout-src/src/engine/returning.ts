import type { AppData } from '../domain/types';
import { addDays, diffDays } from '../domain/util';
import { exOf, type Lib } from './lib';
/** The way back to jumping. Steps are judged by what the leg can do. Two setbacks in four weeks pause it. */
export interface Way { at: number; setbacks: string[]; pausedUntil: string | null }
const PAUSE = 14, WINDOW = 28;
export function way(d: AppData, today: string): Way {
  const a = d.coach.answers, setbacks = (a['return-setbacks']?.value ?? '').split(',').filter((x) => x && diffDays(today, x) < WINDOW), until = setbacks.length >= 2 ? addDays(setbacks.at(-1)!, PAUSE) : null;
  return { at: Math.max(0, +(a['return-phase']?.value ?? 0) || 0), setbacks, pausedUntil: until && until > today ? until : null };
}
/** Worse the next morning: one step back, and the day is remembered. */
export function setback(d: AppData, today: string): AppData['coach'] {
  const w = way(d, today), days = [...new Set([...w.setbacks, today])].join(',');
  return { ...d.coach, answers: { ...d.coach.answers, 'return-phase': { value: String(Math.max(0, w.at - 1)), day: today }, 'return-setbacks': { value: days, day: today } } };
}
/** True when yesterday had jumping or landing in it, which is what a bad morning would be blamed on. */
export const jumpedYesterday = (d: AppData, lib: Lib, today: string) => d.sessions.some((s) => s.day === addDays(today, -1) && s.exercises.some((e) => e.sets.some((x) => x.done) && exOf(lib, e.exerciseId).stresses.includes('impact')));
