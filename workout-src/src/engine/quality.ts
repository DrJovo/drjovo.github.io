import type { Exercise, Session, SetLog } from '../domain/types';

/** Fastest believable time per work set in minutes, rest included. Engineering choice: 20 s of work plus 15 s of rest. */
export const MIN_MINUTES_PER_SET = 35 / 60;
export const doneSets = (s: Session) => s.exercises.flatMap((e) => e.sets.filter((x) => x.done && x.kind === 'work'));
/** True when the clock says the session cannot have happened as logged. */
export const impossiblePace = (workSets: number, minutes: number | undefined) => minutes != null && workSets >= 4 && minutes < workSets * MIN_MINUTES_PER_SET;

/** One friendly question for an entry far outside what is plausible, or null. */
export function oddEntry(set: Pick<SetLog, 'kg' | 'reps' | 'sec'>, ex: Exercise, recentBestKg: number | null): string | null {
  const cap = ex.loading.startsWith('dumbbell') ? 100 : ex.loading === 'machine' || ex.loading === 'plate_loaded' ? 600 : 400;
  if (set.kg != null && (set.kg > cap || (recentBestKg != null && recentBestKg > 0 && set.kg > recentBestKg * 1.6 && set.kg > recentBestKg + 15))) return 'load';
  if (set.reps != null && set.reps > 100) return 'reps';
  if (set.sec != null && set.sec > 3600) return 'time';
  return null;
}
