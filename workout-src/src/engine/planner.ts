import type { DayTemplate, Exercise, Injury, Place, Plan, Profile, Role, Session, Settings, Slot } from '../domain/types';
import { addDays, by, clamp, diffDays, hash, sum, uniq } from '../domain/util';
import { usesLoad, isTimed } from '../domain/units';
import { allowed, available, exOf, LEVEL, type Lib } from './lib';

interface SlotDef { role: Role; patterns: string[]; range: [number, number]; rest: number; sets: number; muscles?: string[] }
const s = (role: Role, patterns: string, range: [number, number], sets: number, rest: number, muscles?: string): SlotDef => ({ role, patterns: patterns.split(' '), range, sets, rest, muscles: muscles?.split(' ') });
const MAIN: [number, number] = [5, 8], MID: [number, number] = [8, 12], HIGH: [number, number] = [10, 15];
const ARMS = [s('accessory', 'elbow_flexion', HIGH, 2, 75), s('accessory', 'elbow_extension', HIGH, 2, 75)];
const CORE = s('core', 'core_anti_extension core_flexion core_anti_rotation core_lateral', HIGH, 2, 60);
const CALF = s('accessory', 'calf_raise', HIGH, 2, 60), DELT = s('accessory', 'shoulder_isolation', HIGH, 2, 60, 'side_delts'), REAR = s('accessory', 'shoulder_isolation horizontal_pull', HIGH, 2, 60, 'rear_delts');
const DAYS: Record<string, { name: string; focus: string; slots: SlotDef[] }> = {
  A: { name: 'Full body A', focus: 'Squat, press, pull', slots: [s('main', 'squat', MAIN, 3, 150), s('main', 'horizontal_push', MAIN, 3, 150), s('secondary', 'vertical_pull', MID, 3, 105), s('secondary', 'hinge hip_extension knee_flexion', MID, 2, 105, 'hamstrings'), DELT, CORE] },
  B: { name: 'Full body B', focus: 'Hinge, overhead, row', slots: [s('main', 'hinge', MAIN, 3, 165), s('main', 'vertical_push', MAIN, 3, 150), s('secondary', 'horizontal_pull', MID, 3, 105), s('secondary', 'lunge squat', MID, 2, 105, 'quads'), ...ARMS, CALF] },
  C: { name: 'Full body C', focus: 'Legs, press, pull, lighter', slots: [s('main', 'horizontal_pull vertical_pull', MAIN, 3, 135), s('secondary', 'horizontal_push', MID, 3, 105, 'chest'), s('secondary', 'lunge squat', MID, 3, 105, 'quads'), s('accessory', 'hip_extension knee_flexion', HIGH, 2, 75, 'hamstrings'), DELT, CALF, CORE] },
  U1: { name: 'Upper A', focus: 'Press and row', slots: [s('main', 'horizontal_push', MAIN, 3, 150), s('main', 'horizontal_pull', MAIN, 3, 135), s('secondary', 'vertical_push', MID, 2, 105), s('secondary', 'vertical_pull', MID, 2, 105), ...ARMS, DELT] },
  L1: { name: 'Lower A', focus: 'Squat', slots: [s('main', 'squat', MAIN, 3, 165), s('secondary', 'hinge', MID, 3, 120), s('accessory', 'knee_flexion hip_extension', HIGH, 2, 75, 'hamstrings glutes'), CALF, CORE] },
  U2: { name: 'Upper B', focus: 'Overhead press and pulldown', slots: [s('main', 'vertical_push', MAIN, 3, 150), s('main', 'vertical_pull', MAIN, 3, 150), s('secondary', 'horizontal_push', MID, 3, 105, 'chest'), s('secondary', 'horizontal_pull', MID, 2, 105), DELT, REAR, ...ARMS] },
  L2: { name: 'Lower B', focus: 'Hinge', slots: [s('main', 'hinge', MAIN, 3, 165), s('secondary', 'lunge squat', MID, 3, 105, 'quads'), s('accessory', 'knee_extension squat', HIGH, 2, 75, 'quads'), CALF, CORE] },
  F: { name: 'Full body', focus: 'A bit of everything', slots: [s('secondary', 'lunge squat', MID, 2, 105, 'quads'), s('secondary', 'horizontal_push', MID, 2, 105, 'chest'), s('secondary', 'vertical_pull horizontal_pull', MID, 2, 105), DELT, CORE] },
  K: { name: 'Skill and engine', focus: 'Skill practice, then easy cardio', slots: [s('skill', 'balance locomotion core_anti_extension', [5, 8], 3, 60), s('conditioning', 'cardio', [1, 1], 1, 0), CORE] },
};
const SPLIT: Record<number, string[]> = { 1: ['A'], 2: ['A', 'B'], 3: ['A', 'B', 'C'], 4: ['U1', 'L1', 'U2', 'L2'], 5: ['U1', 'L1', 'U2', 'L2', 'F'], 6: ['U1', 'L1', 'U2', 'L2', 'F', 'K'], 7: ['U1', 'L1', 'U2', 'L2', 'F', 'K', 'K'] };
export interface Style { id: string; name: string; feel: string; range?: (r: Role, x: [number, number]) => [number, number]; likes: (e: Exercise) => number; volume: number }
export const STYLES: Style[] = [
  { id: 'balanced', name: 'Balanced', feel: 'Heavy first, then enough volume to grow. The safe default.', likes: () => 0, volume: 1 },
  { id: 'strength', name: 'Strength', feel: 'Few lifts, long rests, heavier weights.', range: (r) => (r === 'main' ? [3, 6] : r === 'secondary' ? [6, 10] : [8, 12]), likes: (e) => (e.loading === 'barbell' ? 1 : 0), volume: 0.9 },
  { id: 'muscle', name: 'Muscle', feel: 'More sets, more machines and cables, closer to the limit.', range: (r) => (r === 'main' ? [6, 10] : r === 'secondary' ? [8, 12] : [10, 15]), likes: (e) => (['machine', 'cable', 'dumbbell_pair'].includes(e.loading) ? 0.6 : 0), volume: 1.2 },
  { id: 'athletic', name: 'Athletic', feel: 'Single-leg work, jumps and trunk. Built to carry over to parkour.', likes: (e) => (e.tags.includes('unilateral') || e.goals.includes('power') ? 1 : 0), volume: 0.9 },
  { id: 'minimal', name: 'Minimal', feel: 'The fewest exercises that still work. Short sessions.', likes: (e) => (e.tags.includes('compound') ? 1 : 0), volume: 0.7 },
  { id: 'bodyweight', name: 'Bodyweight and skills', feel: 'Pull-ups, push-ups, levers and handstands instead of a barbell.', likes: (e) => (e.tags.includes('calisthenics') ? 3 : e.loading.startsWith('bodyweight') ? 1.5 : 0), volume: 1 },
];
export const styleOf = (id: string) => STYLES.find((x) => x.id === id) ?? STYLES[0];

/** Small muscles that every press or pull trains anyway. Going over is a side effect, not a mistake. */
const SPILL = ['front_delts', 'triceps', 'biceps'];
export const MAJOR = ['chest', 'lats', 'upper_back', 'quads', 'hamstrings', 'glutes'] as const;
const MINOR: Record<string, number> = { front_delts: 0.6, side_delts: 0.6, biceps: 0.6, triceps: 0.65, calves: 0.6 };
/** Weekly hard sets to aim for. Starts below the research range for a newer lifter. */
export function volumeTargets(p: Profile): Record<string, number> {
  const base = { new: 6, novice: 8, intermediate: 11, advanced: 13 }[p.experience], days = p.days.length, room = clamp((days * p.minutes) / 170, 0.45, 1.25), grow = p.goals.some((g) => g.kind === 'hypertrophy' && g.weight >= 3) ? 1.15 : 1;
  const t = base * room * grow * styleOf(p.style).volume * { steady: 0.9, push: 1, relentless: 1.1 }[p.push];
  const more = (m: string) => (p.more?.includes(m) ? 1.25 : 1);
  return Object.fromEntries([...MAJOR.map((m) => [m, Math.max(2, Math.round(t * more(m)))]), ...Object.entries(MINOR).map(([m, k]) => [m, Math.max(2, Math.round(t * k * more(m)))])]);
}
/** Direct sets count one, indirect sets count half. */
export function volumeOf(rows: { ex: Exercise; sets: number }[]): Record<string, number> {
  const v: Record<string, number> = {};
  for (const { ex, sets } of rows) { if (['flexibility', 'mobility', 'cardio', 'warmup', 'breathing'].includes(ex.modality)) continue; for (const m of ex.primary) v[m] = (v[m] ?? 0) + sets; for (const m of ex.secondary) v[m] = (v[m] ?? 0) + sets * 0.5; }
  return v;
}
/** Minutes one exercise takes: setup, warm-up sets, work and rests. */
export const slotMinutes = (sets: number, rest: number, role: Role, ex: Exercise) => (ex.measurement === 'cardio' ? 20 : 1.4 + (role === 'main' && usesLoad(ex) ? 3 : 0) + sets * ((ex.laterality === 'unilateral' ? 65 : 40) + rest) / 60);
export const templateMinutes = (t: Pick<DayTemplate, 'slots'>, lib: Lib) => 4 + sum(t.slots.map((x) => slotMinutes(x.sets, x.restSec, x.role, exOf(lib, x.exerciseId))));

export interface PickCtx { lib: Lib; profile: Profile; injuries: Injury[]; place: Place; sessions: Session[]; today: string; seed: string; used: Map<string, number>; block: number; /** Exercises to stay with if they fit. */ prefer?: Set<string> }
const MODAL = ['resistance', 'bodyweight', 'core', 'carry', 'power', 'plyometric', 'balance', 'cardio', 'mobility'];
/** Scores an exercise for a slot. Higher is better, and anything unusable is out before scoring. */
export function score(ex: Exercise, slot: { role: Role; patterns: string[]; muscles?: string[]; repRange?: [number, number] }, c: PickCtx): number {
  const p = c.profile, heavy = slot.role === 'main'; let x = 0;
  if (heavy) x += (ex.tags.includes('main-lift') ? 3 : 0) + (ex.tags.includes('compound') ? 1 : 0) + (usesLoad(ex) ? 1.5 : 0) - (ex.laterality === 'bilateral' ? 0 : 1);
  if (slot.role === 'secondary') x += (ex.tags.includes('compound') ? 1.5 : 0) + (usesLoad(ex) ? 1 : 0) - (ex.tags.includes('main-lift') ? 0.8 : 0) - ex.fatigue.systemic * 0.15;
  if (slot.role === 'accessory' || slot.role === 'core') x += (ex.tags.includes('isolation') ? 0.8 : 0) - ex.fatigue.systemic * 0.4 + (usesLoad(ex) ? 0.4 : 0);
  if (slot.muscles) x += slot.muscles.some((m) => ex.primary.includes(m)) ? 2.5 : slot.muscles.some((m) => ex.secondary.includes(m)) ? 0 : -4;
  x += slot.patterns[0] === ex.pattern ? 0.8 : 0;
  x += p.goals.reduce((a, g) => a + (ex.goals.includes(g.kind) ? g.weight * 0.12 : 0), 0) + styleOf(p.style).likes(ex);
  // Locked and preferred exercises get one place. After that they compete like the rest.
  x += (p.likes.includes(ex.id) ? 3 : 0) + (c.used.get(ex.id) ? 0 : p.locks.includes(ex.id) ? 50 : c.prefer?.has(ex.id) ? 20 : 0);
  x -= Math.max(0, ex.difficulty - LEVEL[p.experience] + 1) * 1.6 + (ex.modality === 'power' || ex.modality === 'plyometric' ? 1.5 : 0) + (isTimed(ex) && slot.role !== 'core' ? 2 : 0);
  x -= (c.used.get(ex.id) ?? 0) * 6;
  const last = lastSeen(c.sessions, ex.id);
  if (heavy) x += last ? 1.2 : 0; else if (last && c.block > 0) x -= clamp(1.6 - diffDays(c.today, last) / 60, 0, 1.6);
  return x + (hash(`${c.seed}:${ex.id}`) % 1000) / (heavy ? 4000 : 1100);
}
function lastSeen(sessions: Session[], id: string): string | null { for (let i = sessions.length - 1; i >= 0; i--) if (sessions[i].exercises.some((e) => e.exerciseId === id && e.sets.some((t) => t.done))) return sessions[i].day; return null; }
export function candidates(slot: { role: Role; patterns: string[]; muscles?: string[] }, c: PickCtx): { ex: Exercise; score: number }[] {
  const cap = LEVEL[c.profile.experience];
  return [...c.lib.values()].filter((e) => slot.patterns.includes(e.pattern) && MODAL.includes(e.modality) && !e.tags.includes('no-plan') && e.difficulty <= cap && !e.tags.includes('warmup') && available(e, c.place) && allowed(e, c.profile, c.injuries))
    .map((ex) => ({ ex, score: score(ex, slot, c) })).sort((a, b) => b.score - a.score || (a.ex.id < b.ex.id ? -1 : 1));
}
const NEAR: Record<string, string[]> = { squat: ['lunge', 'knee_extension'], hinge: ['hip_extension', 'knee_flexion'], vertical_pull: ['horizontal_pull', 'grip'], horizontal_pull: ['vertical_pull', 'shoulder_isolation'], vertical_push: ['horizontal_push', 'shoulder_isolation'], horizontal_push: ['vertical_push', 'elbow_extension'], knee_flexion: ['hip_extension', 'hinge'], hip_extension: ['hinge', 'knee_flexion'], lunge: ['squat', 'balance'], shoulder_isolation: ['horizontal_push', 'horizontal_pull'], elbow_flexion: ['vertical_pull', 'horizontal_pull'], elbow_extension: ['horizontal_push'], calf_raise: ['balance'], knee_extension: ['squat', 'lunge'] };
export function choose(slot: { role: Role; patterns: string[]; muscles?: string[] }, c: PickCtx): Exercise | null {
  return candidates(slot, c)[0]?.ex ?? candidates({ ...slot, patterns: uniq(slot.patterns.flatMap((p) => NEAR[p] ?? [])) }, c)[0]?.ex ?? null;
}

export interface PlanInput { profile: Profile; lib: Lib; settings: Settings; injuries: Injury[]; sessions: Session[]; today: string; keep?: Plan | null; id: string; /** Stalled lifts that sit out one block. */ avoid?: string[]; prefer?: string[] }
export function makePlan(inp: PlanInput): Plan {
  const { profile: p, lib, today } = inp, days = [...p.days].sort(by((d) => (d + 6) % 7)), place = p.places.find((x) => x.id === p.placeId) ?? p.places[0], style = styleOf(p.style), block = inp.keep ? inp.keep.block + 1 : 0;
  const targets = volumeTargets(p), used = new Map<string, number>(), names = SPLIT[clamp(days.length, 1, 7)];
  const ctx: PickCtx = { lib, profile: p, injuries: inp.injuries, place, sessions: inp.sessions, today, seed: `${inp.id}:${block}`, used, block, ...(inp.prefer?.length ? { prefer: new Set(inp.prefer) } : {}) };
  const anchors = inp.keep?.anchors ?? []; for (const id of inp.avoid ?? []) if (!p.locks.includes(id)) used.set(id, 2);
  const templates: DayTemplate[] = names.map((n, i): DayTemplate => {
    const d = DAYS[n], defs = style.id === 'minimal' ? d.slots.filter((x) => x.role === 'main' || x.role === 'secondary') : d.slots;
    const slots: (Slot & { muscles?: string[] })[] = [];
    defs.forEach((def, j) => {
      const held = def.role === 'main' ? anchors.map((id) => lib.get(id)).find((e): e is Exercise => !!e && def.patterns.includes(e.pattern) && available(e, place) && allowed(e, p, inp.injuries) && !used.has(e.id)) : undefined;
      const ex = held ?? choose(def, ctx); if (!ex) return;
      used.set(ex.id, (used.get(ex.id) ?? 0) + 1);
      let range = style.range ? style.range(def.role, def.range) : def.range;
      if (!usesLoad(ex)) range = isTimed(ex) ? [1, 1] : ex.repRange ?? [6, 15]; else if (ex.repRange) range = [Math.max(range[0], Math.min(ex.repRange[0], range[1] - 2)), Math.max(range[1], Math.min(range[1], ex.repRange[1]))];
      slots.push({ id: `${n}${i}:${j}`, role: def.role, patterns: def.patterns, exerciseId: ex.id, sets: def.sets, repRange: range, restSec: def.rest, ...(p.locks.includes(ex.id) ? { locked: true } : {}), ...(def.muscles ? { muscles: def.muscles } : {}) });
    });
    return { id: `${n}${i}`, name: names.filter((x) => x === n).length > 1 ? `${d.name} ${names.slice(0, i + 1).filter((x) => x === n).length}` : d.name, focus: d.focus, slots };
  });
  const notes = balance(templates, lib, targets, p.minutes);
  return { id: inp.id, name: `${style.name}, ${days.length} ${days.length === 1 ? 'day' : 'days'}`, createdOn: today, startDay: inp.keep?.startDay ?? today, style: style.id, templates, days, week: Object.fromEntries(spread(names, days).map((ti, i) => [days[i], templates[ti].id])), blockStart: today, blockWeeks: p.experience === 'new' ? 7 : p.experience === 'novice' ? 6 : 5, block, targets, notes, moves: {}, anchors: templates.flatMap((t) => t.slots.filter((x) => x.role === 'main').map((x) => x.exerciseId)).slice(0, 5) };
}
/** Same order as the split. It already alternates upper and lower. */
const spread = (names: string[], days: number[]) => days.map((_, i) => i % names.length);

/** Moves sets between exercises until each muscle sits near its target, inside the time limit. Returns an explanation for what it could not fix. */
export function balance(templates: DayTemplate[], lib: Lib, targets: Record<string, number>, minutes: number): string[] {
  const rows = () => templates.flatMap((t) => t.slots.map((x) => ({ ex: exOf(lib, x.exerciseId), sets: x.sets }))), all = () => templates.flatMap((t) => t.slots.map((x) => ({ t, x, ex: exOf(lib, x.exerciseId) })));
  const muscles = Object.keys(targets), ratio = (v: Record<string, number>, m: string) => (v[m] ?? 0) / targets[m], over = (m: string) => (SPILL.includes(m) ? 1.6 : 1.2), cost = (v: Record<string, number>) => sum(muscles.map((m) => { const r = ratio(v, m), k = m in MINOR ? 1 : 3; return r > over(m) ? k * (r - over(m)) ** 2 : r < 0.9 ? k * (0.9 - r) ** 2 : 0; }));
  const counts = (ex: Exercise) => ex.primary.some((m) => m in targets);
  for (let i = 0; i < 80; i++) {
    const now = cost(volumeOf(rows())); if (now < 1e-4) break;
    let best: { gain: number; run: () => void } | null = null;
    for (const { t, x, ex } of all()) {
      if (!counts(ex) || x.role === 'conditioning' || x.role === 'skill') continue;
      const lo = x.role === 'main' ? (minutes < 35 ? 2 : 3) : x.locked ? 2 : 0, hi = x.role === 'main' ? 5 : 4, least = minutes < 35 ? 1 : 2;
      for (const d of [1, -1]) {
        if (d > 0 && (x.sets >= hi || templateMinutes(t, lib) + (x.restSec + 40) / 60 > minutes * 1.12)) continue;
        const to = x.role !== 'main' && x.sets + d < 2 ? (d < 0 ? lo : least) : x.sets + d; if (to < lo || to === x.sets) continue;
        const was = x.sets; x.sets = to; const gain = now - cost(volumeOf(rows())); x.sets = was;
        if (gain > 1e-4 && (!best || gain > best.gain + 1e-9)) best = { gain, run: () => { x.sets = to; } };
      }
    }
    if (!best) break; best.run();
  }
  for (const t of templates) t.slots = t.slots.filter((x) => x.sets > 0);
  const v = volumeOf(rows());
  return muscles.filter((m) => ratio(v, m) < 0.75 || ratio(v, m) > over(m) + 0.05).filter((m) => Math.abs((v[m] ?? 0) - targets[m]) > 1.5).map((m) => `${NAMES[m] ?? m}: ${Math.round(v[m] ?? 0)} sets a week against a target of ${targets[m]}. ${ratio(v, m) < 1 ? 'Your days, time or equipment leave no room for more.' : 'It comes along with other lifts you need.'}`);
}
export const NAMES: Record<string, string> = { chest: 'Chest', lats: 'Lats', upper_back: 'Upper back', quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', front_delts: 'Front delts', side_delts: 'Side delts', rear_delts: 'Rear delts', biceps: 'Biceps', triceps: 'Triceps', calves: 'Calves', abs: 'Abs', obliques: 'Obliques', forearms: 'Forearms', traps: 'Traps', lower_back: 'Lower back', adductors: 'Adductors', hip_flexors: 'Hip flexors', tibialis: 'Shins' };

/** Which week of the block a day falls in, from 1. The last week of a block is the easy one. */
export const blockWeek = (plan: Plan, day: string) => Math.floor(Math.max(0, diffDays(day, plan.blockStart)) / 7) + 1;
export const isDeloadWeek = (plan: Plan, day: string) => blockWeek(plan, day) === plan.blockWeeks;
export const blockOver = (plan: Plan, day: string) => blockWeek(plan, day) > plan.blockWeeks;
export const blockEnd = (plan: Plan) => addDays(plan.blockStart, plan.blockWeeks * 7);
