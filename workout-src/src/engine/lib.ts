import type { Exercise, ExerciseLog, Injury, Place, Profile, Session, SetLog } from '../domain/types';

export type Lib = Map<string, Exercise>;
export const makeLib = (base: Exercise[], custom: Exercise[] = []): Lib => new Map([...base, ...custom].map((e) => [e.id, e.aliases ? e : { ...e, aliases: [] }]));
const missing = (id: string): Exercise => ({ id, name: id.replace(/-/g, ' '), aliases: [], modality: 'resistance', pattern: 'other', family: 'other', primary: [], secondary: [], equipment: [], difficulty: 1, measurement: 'weight_reps', loading: 'none', laterality: 'bilateral', strategy: 'double', fatigue: { systemic: 1, local: 1, axial: 0 }, goals: [], tags: [], stresses: [], progressions: [], regressions: [], substitutes: [] });
/** History may name an exercise the library no longer has. It still needs to be shown. */
export const exOf = (lib: Lib, id: string): Exercise => lib.get(id) ?? missing(id);

export interface Exposure { session: Session; log: ExerciseLog; day: string; sets: SetLog[] }
/** Finished work sets for one exercise, oldest first. */
export function exposures(sessions: Session[], exerciseId: string): Exposure[] {
  const out: Exposure[] = [];
  for (const session of sessions) for (const log of session.exercises) if (log.exerciseId === exerciseId) { const sets = log.sets.filter((s) => s.done && s.kind === 'work'); if (sets.length) out.push({ session, log, day: session.day, sets }); }
  return out.sort((a, b) => (a.session.startedAt < b.session.startedAt ? -1 : 1));
}
/** Exposures the engine may learn from: real, complete enough and not an easy week. */
export const usable = (xs: Exposure[]) => xs.filter((x) => !x.session.suspicious).map((x) => ({ ...x, sets: x.sets.filter((s) => s.quality !== 'suspicious') })).filter((x) => x.sets.length);

/** What each sore region should avoid. Reviewed from v1's injury presets. */
export const REGION: Record<string, { muscles: string[]; stresses: string[]; patterns: string[]; name: string }> = {
  ankle: { name: 'ankle', muscles: ['calves', 'tibialis'], stresses: ['impact'], patterns: ['jump', 'sprint'] },
  calf: { name: 'calf', muscles: ['calves'], stresses: ['impact'], patterns: ['jump', 'sprint'] },
  knee: { name: 'knee', muscles: ['quads'], stresses: ['impact', 'deep_knee_flexion'], patterns: ['jump', 'sprint', 'knee_extension'] },
  hamstring: { name: 'hamstring', muscles: ['hamstrings'], stresses: [], patterns: ['sprint', 'hinge', 'knee_flexion'] },
  hip: { name: 'hip', muscles: ['glutes', 'hip_flexors', 'adductors'], stresses: ['impact'], patterns: ['lunge', 'hip_adduction', 'jump', 'sprint'] },
  lower_back: { name: 'lower back', muscles: ['lower_back'], stresses: ['spinal_axial', 'spinal_flexion', 'spinal_extension'], patterns: ['hinge', 'olympic'] },
  neck: { name: 'neck', muscles: ['traps'], stresses: ['overhead', 'inversion'], patterns: [] },
  shoulder: { name: 'shoulder', muscles: ['front_delts', 'side_delts', 'rear_delts'], stresses: ['overhead', 'shoulder_extension', 'hanging'], patterns: ['vertical_push', 'throw'] },
  elbow: { name: 'elbow', muscles: ['forearms'], stresses: ['grip_intensive'], patterns: ['elbow_extension', 'elbow_flexion'] },
  wrist: { name: 'wrist', muscles: ['forearms'], stresses: ['wrist_extension', 'grip_intensive'], patterns: ['grip'] },
  chest: { name: 'chest', muscles: ['chest'], stresses: [], patterns: ['horizontal_push'] },
};
export const regionOf = (r: string): string => { const k = r.toLowerCase().replace(/s$/, '').replace('lumbar', 'lower_back').replace('lower-back', 'lower_back').replace('achille', 'ankle'); return Object.keys(REGION).find((x) => k.includes(x)) ?? k; };
export function hurtBy(ex: Exercise, region: string): boolean {
  const r = REGION[regionOf(region)]; if (!r) return false;
  return r.patterns.includes(ex.pattern) || ex.stresses.some((s) => r.stresses.includes(s));
}
export const LEVEL: Record<Profile['experience'], number> = { new: 2, novice: 3, intermediate: 4, advanced: 5 };
const LOUD = ['jump', 'sprint', 'olympic', 'throw'];
const FREE = new Set(['wall', 'mat', 'open_space']);

export function available(ex: Exercise, place: Place): boolean {
  if (!ex.equipment.every((e) => place.equipment.includes(e) || (e === 'mat' && FREE.has(e)) || (e === 'plate' && place.equipment.includes('barbell')))) return false;
  return !(place.quiet && (LOUD.includes(ex.pattern) || ex.stresses.includes('impact')));
}
export function allowed(ex: Exercise, p: Profile, injuries: Injury[]): boolean {
  if (p.bans.includes(ex.id)) return false;
  for (const r of p.cannot) if ((r.scope === 'exercise' && r.ref === ex.id) || (r.scope === 'pattern' && r.ref === ex.pattern) || (r.scope === 'stress' && ex.stresses.includes(r.ref)) || (r.scope === 'muscle' && ex.primary.includes(r.ref))) return false;
  return !injuries.some((i) => i.status === 'active' && hurtBy(ex, i.region));
}
