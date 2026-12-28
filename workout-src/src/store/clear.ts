import type { AppData } from '../domain/types';
import { weekStart } from '../domain/util';
/** Removes everything that was logged and keeps everything he set up. The plan starts again today, so days before the clearing are not called missed. */
export function clearWorkouts(d: AppData, today: string, now: string): AppData {
  return { ...d, sessions: [], forecasts: [], events: [], marks: [], checkins: [], archive: [], active: null, meta: { ...d.meta, createdAt: now }, coach: { ...d.coach, said: [], pending: undefined },
    plan: d.plan && { ...d.plan, startDay: today, blockStart: weekStart(today), moves: {} } };
}
