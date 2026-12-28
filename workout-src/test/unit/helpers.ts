import type { AppData, Exercise, ExerciseLog, PainLevel, Session, SetLog } from '../../src/domain/types';
import raw from '../../src/content/library.json';
import { LB } from '../../src/domain/units';
import { addDays } from '../../src/domain/util';
import { makeLib } from '../../src/engine/lib';
import { rxCtx } from '../../src/engine/session';
import { emptyData } from '../../src/store/defaults';

export const lib = makeLib(raw as unknown as Exercise[]);
export const T = '2027-03-01';
export interface S { lb?: number; reps?: number; rir?: number | null; failed?: boolean; sec?: number; v1?: boolean; quality?: SetLog['quality']; target?: number; open?: boolean }
export const mkSet = (x: S, i = 0): SetLog => ({ id: `s${i}`, kind: 'work', done: true, quality: x.quality ?? 'normal', target: { reps: x.target ?? x.reps, ...(x.open ? { repsMax: 30, open: true } : {}) }, ...(x.lb != null ? { kg: x.lb * LB } : {}), ...(x.reps != null ? { reps: x.reps } : {}), ...(x.sec ? { sec: x.sec } : {}), rir: x.rir ?? null, ...(x.rir != null ? { rirSource: x.v1 ? 'v1-maybe-default' as const : 'rated' as const } : {}), ...(x.failed ? { failed: true } : {}) });
export const mkLog = (exerciseId: string, sets: S[], o: Partial<ExerciseLog> & { hurt?: PainLevel } = {}): ExerciseLog => { const { hurt, ...r } = o; return { id: exerciseId, exerciseId, role: 'main', restSec: 150, repRange: [5, 8], sets: sets.map(mkSet), ...(hurt ? { pain: { level: hurt, at: '' } } : {}), ...r }; };
export const mkSession = (ago: number, exercises: ExerciseLog[], o: Partial<Session> = {}): Session => { const day = addDays(T, -ago); return { id: `x${ago}`, day, name: 'Upper A', kind: 'plan', status: 'done', startedAt: `${day}T17:00:00.000Z`, minutes: 45, exercises, ...o }; };
export const world = (sessions: Session[], o: Partial<AppData> = {}): AppData => { const d = emptyData('2027-01-01T00:00:00.000Z'); d.profile.kg = 75; return { ...d, sessions: [...sessions].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1)), ...o }; };
export const ctxOf = (d: AppData, x = {}) => rxCtx(d, lib, T, x);
export const lbs = (kg?: number) => Math.round((kg ?? NaN) / LB * 100) / 100;
