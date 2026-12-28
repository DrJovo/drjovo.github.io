import type { Exercise, Settings, SetLog, SetTarget, Units } from './types';

export const LB = 0.45359237;
export const toUnit = (kg: number, u: Units) => (u === 'lb' ? kg / LB : kg);
export const fromUnit = (x: number, u: Units) => (u === 'lb' ? x * LB : x);
/** Display number with float noise removed: 45 lb stored as kilograms reads 45, never 44.99. */
export const showNum = (kg: number, u: Units) => { const v = Math.round(toUnit(kg, u) * 4) / 4; return Number.isInteger(v) ? String(v) : String(+v.toFixed(2)); };
export const showLoad = (kg: number, u: Units, ex?: Pick<Exercise, 'loading'>) =>
  `${showNum(kg, u)} ${u}${ex?.loading === 'dumbbell_pair' ? ' each' : ex?.loading === 'assisted' ? ' of help' : ''}`;

export const PLATES: Record<Units, number[]> = { lb: [45, 35, 25, 10, 5, 2.5], kg: [25, 20, 15, 10, 5, 2.5, 1.25] };
export const defaultSettings = (units: Units = 'lb'): Settings => ({
  units, theme: 'system', text: 'standard', sound: true, awake: true, haptics: true, talk: 'normal',
  barKg: fromUnit(units === 'lb' ? 45 : 20, units), plates: PLATES[units].map((p) => fromUnit(p, units)),
  dumbbellStepKg: fromUnit(units === 'lb' ? 5 : 2, units), machineStepKg: fromUnit(units === 'lb' ? 10 : 5, units),
});

/** Can take a weight at all, such as a belt on pull-ups. */
export const takesLoad = (ex: Exercise) => ['weight_reps', 'distance_load', 'assisted_reps'].includes(ex.measurement) || ex.loading === 'bodyweight_plus';
/** Progresses mainly by weight. Plain pull-ups, dips and push-ups progress by reps until he adds weight himself. */
export const usesLoad = (ex: Exercise) => takesLoad(ex) && (ex.loading !== 'bodyweight_plus' || ex.id.startsWith('weighted'));
export const isTimed = (ex: Exercise) => ['timed', 'hold', 'intervals'].includes(ex.measurement);
const EZ = (ex: Exercise) => ex.equipment.includes('ez_bar');
export const barFor = (ex: Exercise, s: Settings) => (EZ(ex) ? fromUnit(s.units === 'lb' ? 25 : 10, s.units) : ex.equipment.includes('trap_bar') ? fromUnit(s.units === 'lb' ? 55 : 25, s.units) : s.barKg);

/** The smallest real change this equipment allows, and the lightest possible load. */
export function grid(ex: Exercise, s: Settings): { step: number; min: number } {
  switch (ex.loading) {
    case 'barbell': return { step: 2 * Math.min(...s.plates), min: barFor(ex, s) };
    case 'plate_loaded': return { step: 2 * Math.min(...s.plates), min: 0 };
    case 'dumbbell_pair': case 'dumbbell_single': return { step: s.dumbbellStepKg, min: s.dumbbellStepKg };
    case 'kettlebell': return { step: s.units === 'lb' ? fromUnit(10, 'lb') : 4, min: s.units === 'lb' ? fromUnit(15, 'lb') : 8 };
    case 'cable': return { step: fromUnit(s.units === 'lb' ? 5 : 2.5, s.units), min: fromUnit(s.units === 'lb' ? 5 : 2.5, s.units) };
    case 'machine': return { step: s.machineStepKg, min: s.machineStepKg };
    case 'assisted': return { step: s.machineStepKg, min: 0 };
    case 'bodyweight_plus': return { step: fromUnit(s.units === 'lb' ? 5 : 2.5, s.units), min: 0 };
    default: return { step: fromUnit(s.units === 'lb' ? 5 : 2.5, s.units), min: 0 };
  }
}
export function roundLoad(kg: number, ex: Exercise, s: Settings, dir: 'near' | 'down' | 'up' = 'near'): number {
  const { step, min } = grid(ex, s), n = (kg - min) / step;
  const k = dir === 'near' ? Math.round(n) : dir === 'down' ? Math.floor(n + 1e-6) : Math.ceil(n - 1e-6);
  return min + Math.max(0, k) * step;
}
/** Plates for one side, heaviest first. Null when the load cannot be built. */
export function platesPerSide(kg: number, bar: number, plates: number[]): number[] | null {
  let left = (kg - bar) / 2; const out: number[] = [];
  if (left < -1e-6) return null;
  for (const p of [...plates].sort((a, b) => b - a)) while (left >= p - 1e-6 && out.length < 12) { out.push(p); left -= p; }
  return Math.abs(left) < 1e-3 ? out : null;
}
/** The fewest plate moves on one side, starting from what is really on the bar. */
export function loadBar(on: number[], bar: number, kg: number, plates: number[]): { off: number[]; on: number[]; now: number[] } | null {
  const side = platesPerSide(kg, bar, plates); if (!side) return null; const diff = (kg - bar) / 2 - on.reduce((a, b) => a + b, 0), near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  const rest = [...on], add = side.filter((p) => { const i = rest.findIndex((q) => near(q, p)); if (i < 0) return true; rest.splice(i, 1); return false; }), ways = [{ off: rest, on: add, now: side }];
  if (diff > 1e-3) { const more = platesPerSide(diff * 2, 0, plates); if (more) ways.push({ off: [], on: more, now: [...on, ...more] }); }
  if (diff < -1e-3) for (let m = 1; m < 1 << Math.min(on.length, 10); m++) { const off = on.filter((_, i) => m & (1 << i)); if (near(off.reduce((a, b) => a + b, 0), -diff)) ways.push({ off, on: [], now: on.filter((_, i) => !(m & (1 << i))) }); }
  return ways.sort((a, b) => a.off.length + a.on.length - b.off.length - b.on.length || a.off.length - b.off.length)[0];
}
/** What to add and take off one side to go from one load to the next. */
export function plateChange(from: number[], to: number[]): { off: number[]; on: number[] } {
  let same = 0; while (same < from.length && same < to.length && Math.abs(from[same] - to[same]) < 1e-6) same++;
  return { off: from.slice(same), on: to.slice(same) };
}

const n = (x: number, one: string, many = one + 's') => `${x} ${x === 1 ? one : many}`;
export const plural = n;
/** "3 x 8 at 115" for a list of sets that are all the same. */
export function setsOf(count: number, t: SetTarget, ex: Exercise, u: Units): string {
  const one = t.minutes ? `${t.minutes} min` : showAmount(t, ex, u), m = one.match(/^(.*?) x (.*)$/); return `${count > 1 ? `${count} x ` : ''}${m ? `${m[2]} at ${m[1]}` : one}`;
}
export const showSec = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
export function showAmount(t: SetTarget | SetLog, ex: Exercise, u: Units): string {
  const load = t.kg != null && (t.kg > 0 || ex.loading === 'barbell') && takesLoad(ex) && (t.kg > 0 || ex.loading === 'barbell') ? showNum(t.kg, u) : null;
  if (t.minutes != null) return `${Math.round(t.minutes)} min`;
  if (t.meters != null) return load ? `${load} x ${t.meters} m` : `${t.meters} m`;
  if (t.sec != null && t.reps == null) return load ? `${load} x ${showSec(t.sec)}` : showSec(t.sec);
  const reps = t.reps ?? 0;
  if (load == null) return n(reps, 'rep');
  return ex.loading === 'bodyweight_plus' ? `+${load} x ${reps}` : `${load} x ${reps}`;
}
