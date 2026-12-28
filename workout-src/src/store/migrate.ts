import type { AppData, Archive, CheckIn, Commitment, Entry, Ev, Exercise, ExerciseLog, Injury, PainLevel, Profile, Role, Session, SetLog, Stamp } from '../domain/types';
import { checksum, clamp, isDay, mean, uniq } from '../domain/util';
import { defaultSettings, fromUnit, PLATES } from '../domain/units';
import { doneSets, impossiblePace } from '../engine/quality';
import { emptyData, FULL_GYM, PLACE_PRESETS } from './defaults';

export const V1_DB = 'adaptive-workout-manager';
export const V1_ACTIVE = 'wm.activeSession';
export const V1_FORMAT = 'adaptive-workout-manager-backup';
export const V1_STORES = ['goals', 'plans', 'planChanges', 'sessions', 'readiness', 'repMaxes', 'benchmarks', 'bodyweights', 'recommendations', 'routineLogs', 'restrictions', 'injuries', 'activityProfiles', 'customExercises', 'snapshots', 'inferred'] as const;

type Rec = Record<string, any>;
export type V1Data = { profile: Rec | null; settings: Rec | null; meta: Rec | null } & Record<(typeof V1_STORES)[number], Rec[]>;
export interface MigrationReport { sessions: number; sets: number; reps: number; firstDay?: string; lastDay?: string; weakRatings: number; suspicious: number; kept: string[]; problems: string[] }

const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined);
const stamp = (x: unknown, fallback: Stamp): Stamp => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? x : fallback);
const rows = (x: unknown): Rec[] => (Array.isArray(x) ? x.filter((r) => r && typeof r === 'object') : []);
const ROLES: Record<string, Role> = { power: 'power', main: 'main', secondary: 'secondary', accessory: 'accessory', core: 'core', rehab: 'rehab', conditioning: 'conditioning', mobility: 'mobility', skill: 'skill' };

/** Drops keys whose value is undefined, so a record equals itself after a trip through JSON. */
export function tidy<T extends object>(o: T): T { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]; return o; }

function convertSet(s: Rec, id: string, painful: boolean): SetLog {
  const p: Rec = s.planned ?? {}, a: Rec = s.actual ?? {}, done = !!s.done;
  const rir = num(a.rir);
  const amount = { reps: num(a.reps), kg: num(a.load), sec: num(a.seconds), meters: num(a.distanceM), minutes: num(a.minutes) };
  return tidy<SetLog>({
    id, kind: s.kind === 'warmup' ? 'warmup' : 'work', done, ...(done ? amount : {}),
    target: tidy({ reps: num(p.reps), repsMax: num(p.repsMax), kg: num(p.load), sec: num(p.seconds), meters: num(p.distanceM), minutes: num(p.minutes), rir: num(p.rir) }),
    rir: done && rir != null ? rir : null,
    rirSource: done && rir != null ? (rir === num(p.rir) ? 'v1-maybe-default' : 'v1') : undefined,
    failed: s.failed ? true : undefined, entry: done ? ('migrated' as Entry) : undefined, quality: painful ? 'pain' : 'normal',
  });
}
export function convertSession(s: Rec, now: Stamp): Session {
  const id = String(s.id), startedAt = stamp(s.startedAt, isDay(s.date) ? `${s.date}T12:00:00.000Z` : now);
  const exercises: ExerciseLog[] = rows(s.exercises).map((e, i) => {
    const plan: Rec | undefined = rows(s.planned?.exercises).find((p) => p.id === e.plannedId);
    const level: PainLevel | undefined = e.pain ? (e.pain.severity === 'sharp' || e.pain.severity === 'severe' ? 3 : e.pain.severity === 'discomfort' ? 1 : 2) : undefined;
    const lo = num(plan?.scheme?.repsMin), hi = num(plan?.scheme?.repsMax);
    return tidy<ExerciseLog>({
      id: str(e.id) ?? `${id}:${i}`, exerciseId: String(e.exerciseId), role: ROLES[e.role] ?? 'accessory',
      sets: rows(e.sets).map((x, j) => convertSet(x, `${str(e.id) ?? `${id}:${i}`}:${j}`, !!level)), restSec: num(plan?.scheme?.restSec) ?? 90,
      repRange: lo && hi ? [lo, hi] : undefined, note: str(e.note) ?? str(e.notes), skipped: e.skipped ? true : undefined,
      swappedFrom: str(e.substitutedFrom), pain: level ? tidy({ level, region: str(e.pain.region), at: stamp(e.pain.at, startedAt) }) : undefined,
    });
  });
  const minutes = num(s.durationMin);
  const out = tidy<Session>({
    id, day: isDay(s.date) ? s.date : startedAt.slice(0, 10), name: str(s.planned?.name) ?? str(s.quick?.name) ?? str(s.quick?.title) ?? 'Workout',
    kind: s.quick ? 'quick' : 'plan', status: s.status === 'completed' ? 'done' : 'partial', startedAt,
    finishedAt: str(s.finishedAt), minutes, planId: str(s.planId), templateId: str(s.templateId), exercises,
    effort: num(s.sessionRpe), note: str(s.notes), deload: s.planned?.deload ? true : undefined, source: 'v1',
  });
  if (impossiblePace(doneSets(out).length, minutes)) out.suspicious = true;
  return out;
}

const GOAL_MAP: Record<string, string> = { cardio_endurance: 'conditioning', muscular_endurance: 'conditioning', flexibility: 'mobility', power: 'athletic', athleticism: 'athletic', general_health: 'health' };
function convertProfile(p: Rec, goals: Rec[], restrictions: Rec[]): Profile {
  const base = emptyData('').profile, gear = Array.isArray(p.equipment) && p.equipment.length ? p.equipment.map(String) : FULL_GYM;
  const days = Array.isArray(p.trainingDays) ? uniq(p.trainingDays.map(Number).filter((d: number) => d >= 0 && d <= 6)).sort() : base.days;
  const kinds = new Map<string, number>();
  for (const g of goals) if (g.status === 'active' && g.kind !== 'specific') { const k = GOAL_MAP[g.kind] ?? String(g.kind); kinds.set(k, Math.max(kinds.get(k) ?? 0, num(g.priority) ?? 2)); }
  return tidy<Profile>({
    ...base, name: str(p.name), age: num(p.age), heightCm: num(p.heightCm), kg: num(p.bodyweightKg), sex: str(p.sex),
    experience: ['new', 'novice', 'intermediate', 'advanced'].includes(p.experience) ? p.experience : p.experience === 'expert' ? 'advanced' : 'novice',
    goals: kinds.size ? [...kinds].map(([kind, weight]) => ({ id: kind, kind, weight })) : base.goals,
    days: days.length ? days : base.days, minutes: clamp(num(p.sessionMinutes) ?? 50, 10, 150),
    places: PLACE_PRESETS.map((x) => (x.id === 'gym' ? { ...x, equipment: gear } : { ...x })),
    likes: Array.isArray(p.likes) ? p.likes.map(String) : [], bans: Array.isArray(p.dislikes) ? p.dislikes.map(String) : [],
    cannot: [...restrictions, ...rows(p.cannotDo)].map((r, i) => ({ id: str(r.id) ?? `r${i}`, label: str(r.label) ?? String(r.ref), scope: ['stress', 'pattern', 'exercise', 'muscle'].includes(r.scope) ? r.scope : 'exercise', ref: String(r.ref) })),
    weekMin: Math.max(1, Math.min(days.length || 2, Math.ceil((days.length || 3) / 2))), weekStretch: Math.max(1, days.length || 3),
  });
}

/** Pure conversion of everything v1 stored. The raw rows are archived untouched, so nothing is dropped silently. */
export function convertV1(v1: V1Data, now: Stamp, from: 'device' | 'file', activeRaw?: Rec | null): { data: AppData; report: MigrationReport } {
  const data = emptyData(now), s: Rec = v1.settings ?? {}, units = s.units === 'kg' ? 'kg' : 'lb';
  data.profile = convertProfile(v1.profile ?? {}, rows(v1.goals), rows(v1.restrictions));
  const inc = num(s.barbellIncrementKg);
  data.settings = {
    ...defaultSettings(units), theme: ['light', 'dark', 'system'].includes(s.theme) ? s.theme : 'system', text: s.textSize && s.textSize !== 'standard' ? 'large' : 'standard',
    sound: s.restSound !== false, awake: s.keepAwake !== false, barKg: num(s.barKg) ?? fromUnit(units === 'lb' ? 45 : 20, units),
    dumbbellStepKg: num(s.dumbbellIncrementKg) ?? fromUnit(units === 'lb' ? 5 : 2, units), machineStepKg: num(s.machineIncrementKg) ?? fromUnit(units === 'lb' ? 10 : 5, units),
    ...(inc ? { plates: uniq([...PLATES[units].map((p) => fromUnit(p, units)).filter((p) => p > inc / 2 + 1e-6), inc / 2]) } : {}), ...(s.demo ? { demo: true } : {}),
  };
  const activeId = activeRaw && typeof activeRaw === 'object' ? String(activeRaw.id) : null;
  data.sessions = rows(v1.sessions).filter((x) => String(x.id) !== activeId || x.status === 'completed').map((x) => convertSession(x, now)).sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
  data.checkins = rows(v1.readiness).filter((r) => isDay(r.date)).map((r): CheckIn => {
    const parts = [num(r.sleep), num(r.energy), num(r.stress), num(r.soreness)].filter((x): x is number => x != null), m = parts.length ? mean(parts) : 3;
    return tidy<CheckIn>({ id: String(r.id), day: r.date, at: stamp(r.createdAt, now), feel: r.ill || m < 2.5 ? 'rough' : m < 3.6 ? 'okay' : 'good', sleep: num(r.sleep), energy: num(r.energy), stress: num(r.stress), soreness: num(r.soreness), ill: r.ill || r.illness ? 'mild' : undefined, source: 'v1' });
  });
  data.injuries = rows(v1.injuries).map((r): Injury => tidy<Injury>({
    id: String(r.id), presetId: str(r.presetId), region: str(r.region) ?? String(r.presetId ?? 'other').replace(/-(strain|sprain|pain|tendinopathy|soreness)$/, ''), side: ['left', 'right', 'both'].includes(r.side) ? r.side : 'none',
    startedOn: isDay(r.startedOn) ? r.startedOn : now.slice(0, 10), status: r.status === 'resolved' ? 'resolved' : 'active', resolvedOn: isDay(r.resolvedOn) ? r.resolvedOn : undefined, seen: r.professional?.seen ? true : undefined,
    checks: rows(r.checkIns).filter((c) => isDay(c.date)).map((c) => tidy({ day: c.date, at: stamp(c.at, now), pain: num(c.pain) ?? 0, worseNextMorning: c.worseNextMorning ? true : undefined, note: str(c.note) })),
  }));
  data.commitments = rows(v1.goals).filter((g) => g.target && isDay(g.target.targetDate) && num(g.target.value) != null && (str(g.target.exerciseId) || str(g.target.benchmarkId))).map((g): Commitment => {
    const day = stamp(g.createdAt, now).slice(0, 10), t = g.target;
    return tidy<Commitment>({ id: String(g.id), title: str(g.title) ?? 'Goal', metric: t.metric === 'reps' ? 'reps' : t.exerciseId ? 'load' : 'mark', exerciseId: str(t.exerciseId), markId: str(t.benchmarkId), value: t.value, by: t.targetDate, madeOn: day, status: g.status === 'active' ? 'active' : 'met', history: [{ on: day, value: t.value, by: t.targetDate }] });
  });
  // What he committed to has a place in every plan.
  data.profile.locks = uniq([...data.profile.locks, ...data.commitments.filter((c) => c.status === 'active' && c.exerciseId).map((c) => c.exerciseId!)]);
  data.marks = rows(v1.benchmarks).filter((b) => isDay(b.date) && num(b.value) != null).map((b) => ({ id: String(b.id), markId: String(b.benchmarkId), day: b.date, value: b.value }));
  data.weights = rows(v1.bodyweights).filter((b) => isDay(b.date) && num(b.kg) != null).map((b) => ({ id: String(b.id), day: b.date, kg: b.kg }));
  data.custom = rows(v1.customExercises).filter((x) => str(x.id) && str(x.name)).map((x) => ({ ...(x as Exercise), custom: true }));
  data.events = rows(v1.routineLogs).filter((r) => isDay(r.date)).map((r): Ev => ({ id: `v1:${r.id}`, at: stamp(r.completedAt ?? r.at, `${r.date}T12:00:00.000Z`), day: r.date, type: 'mobility', data: { title: str(r.routine?.title) ?? 'Mobility', slot: r.slot ?? '' } }));
  data.archive = [{ id: 'v1:singles', rows: [{ profile: v1.profile, settings: v1.settings, meta: v1.meta }] }, ...V1_STORES.map((k): Archive => ({ id: `v1:${k}`, rows: rows(v1[k]) }))];
  if (activeId && activeRaw && activeRaw.status !== 'completed') {
    const session = convertSession(activeRaw, now), at = Math.max(0, session.exercises.findIndex((e) => !e.skipped && e.sets.some((x) => !x.done)));
    delete session.minutes; delete session.suspicious;
    data.active = { session, at, phase: 'set', startedMs: Date.parse(session.startedAt), updatedAt: Date.parse(now), undo: [] };
    data.archive.push({ id: 'v1:active', rows: [activeRaw] });
  }
  const sets = data.sessions.flatMap(doneSets);
  data.meta = { schema: 4, createdAt: stamp(v1.meta?.createdAt ?? v1.profile?.createdAt, now), onboarded: true, v1: { at: now, sessions: data.sessions.length, sets: sets.length, from } };
  const report: MigrationReport = {
    sessions: data.sessions.length, sets: sets.length, reps: sets.reduce((a, x) => a + (x.reps ?? 0), 0), firstDay: data.sessions[0]?.day, lastDay: data.sessions.at(-1)?.day,
    weakRatings: sets.filter((x) => x.rirSource === 'v1-maybe-default').length, suspicious: data.sessions.filter((x) => x.suspicious).length,
    kept: ['Planned sessions, old suggestions and fitness scores are archived, not used'], problems: verify(v1, data, activeId),
  };
  return { data, report };
}

interface Tally { n: number; first: string; last: string; reps: Map<string, number>; volume: Map<string, number>; best: Map<string, number> }
const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
/** Compares v1 and v2 independently: counts, dates, reps, volume and the heaviest set per exercise. */
function verify(v1: V1Data, data: AppData, activeId: string | null): string[] {
  const t = (): Tally => ({ n: 0, first: '9', last: '', reps: new Map(), volume: new Map(), best: new Map() }), a = t(), b = t();
  const count = (x: Tally, day: string) => { x.n++; if (day < x.first) x.first = day; if (day > x.last) x.last = day; };
  const set = (x: Tally, ex: string, reps: number, kg: number) => { add(x.reps, ex, reps); add(x.volume, ex, reps * kg); x.best.set(ex, Math.max(x.best.get(ex) ?? 0, kg)); };
  for (const s of rows(v1.sessions)) { if (String(s.id) === activeId && s.status !== 'completed') continue; count(a, isDay(s.date) ? s.date : String(s.startedAt).slice(0, 10)); for (const e of rows(s.exercises)) for (const x of rows(e.sets)) if (x.done) set(a, String(e.exerciseId), num(x.actual?.reps) ?? 0, num(x.actual?.load) ?? 0); }
  for (const s of data.sessions) { count(b, s.day); for (const e of s.exercises) for (const x of e.sets) if (x.done) set(b, e.exerciseId, x.reps ?? 0, x.kg ?? 0); }
  const bad: string[] = [];
  if (a.n !== b.n) bad.push(`sessions: ${a.n} before, ${b.n} after`);
  if (a.n && (a.first !== b.first || a.last !== b.last)) bad.push('date range changed');
  for (const [name, x, y] of [['reps', a.reps, b.reps], ['volume', a.volume, b.volume], ['best load', a.best, b.best]] as const) {
    if (x.size !== y.size) bad.push(`${name}: exercise count changed`);
    for (const [k, v] of x) if (Math.abs((y.get(k) ?? -1) - v) > 1e-6 * Math.max(1, v)) bad.push(`${name} changed for ${k}`);
  }
  for (const [k, from, to] of [['check-ins', v1.readiness, data.checkins], ['injuries', v1.injuries, data.injuries], ['benchmarks', v1.benchmarks, data.marks], ['weights', v1.bodyweights, data.weights]] as const) if (rows(from).length !== to.length) bad.push(`${k}: ${rows(from).length} before, ${to.length} after`);
  return bad;
}
export const v1Checksum = (d: unknown) => checksum(d);
