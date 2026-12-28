import { COLLECTIONS, SINGLES, type AppData, type Stamp } from '../domain/types';
import { checksum, isDay } from '../domain/util';
import { emptyData } from './defaults';
import { convertV1, V1_FORMAT, V1_STORES, v1Checksum, type MigrationReport, type V1Data } from './migrate';

export const FORMAT = 'workout-v2-backup';
export const SCHEMA = 4;
export interface Backup { format: string; schema: number; app: string; exportedAt: Stamp; counts: Record<string, number>; checksum: string; data: AppData }

export function makeBackup(data: AppData, app: string, now: Stamp): Backup {
  const clean = JSON.parse(JSON.stringify(data)) as AppData;
  return { format: FORMAT, schema: SCHEMA, app, exportedAt: now, counts: Object.fromEntries(COLLECTIONS.map((k) => [k, clean[k].length])), checksum: checksum(clean), data: clean };
}
export type Import = { ok: true; data: AppData; kind: 'v1' | 'v2'; report?: MigrationReport; dropped: number } | { ok: false; error: string };
const obj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Rebuilds a well-formed AppData from untrusted input. Bad rows are dropped and counted, never trusted. */
export function sanitize(raw: unknown, now: Stamp): { data: AppData; dropped: number } {
  const base = emptyData(now), out = base as unknown as Record<string, unknown>; let dropped = 0;
  if (!obj(raw)) return { data: base, dropped };
  for (const k of SINGLES) if (obj(raw[k])) out[k] = k === 'active' || k === 'plan' || k === 'booking' ? raw[k] : { ...(out[k] as object), ...raw[k] };
  for (const k of COLLECTIONS) {
    const list = Array.isArray(raw[k]) ? raw[k] : [], seen = new Set<string>();
    out[k] = list.filter((r: unknown) => {
      const ok = obj(r) && typeof r.id === 'string' && !seen.has(r.id) && (k !== 'sessions' || (isDay(r.day) && typeof r.startedAt === 'string' && Array.isArray(r.exercises) && r.exercises.every((e: any) => obj(e) && typeof e.exerciseId === 'string' && Array.isArray(e.sets) && e.sets.every(goodSet))))
        && (!['checkins', 'marks', 'weights', 'forecasts', 'events'].includes(k) || isDay(r.day));
      if (ok) seen.add((r as { id: string }).id); else dropped++;
      return ok;
    });
  }
  const a = base.active; if (a && !(obj(a.session) && Array.isArray(a.session.exercises) && typeof a.at === 'number')) base.active = null;
  if (base.plan && !(Array.isArray(base.plan.templates) && obj(base.plan.week))) base.plan = null;
  return { data: base, dropped };
}
const okNum = (x: unknown) => x === undefined || (typeof x === 'number' && Number.isFinite(x) && x >= 0);
function goodSet(s: any): boolean { return obj(s) && obj(s.target) && okNum(s.reps) && okNum(s.kg) && okNum(s.sec) && (s.rir === null || okNum(s.rir)); }

export function readBackup(text: string, now: Stamp): Import {
  let f: any; try { f = JSON.parse(text); } catch { return { ok: false, error: 'This file is not readable. It may be damaged or not a backup.' }; }
  if (!obj(f) || !obj(f.data)) return { ok: false, error: 'This is not a workout backup.' };
  if (f.format === V1_FORMAT) {
    if (!(f.schemaVersion <= 3)) return { ok: false, error: 'This backup is from a newer version than this app can read.' };
    if (typeof f.checksum === 'string' && v1Checksum(f.data) !== f.checksum) return { ok: false, error: 'This backup was changed or damaged after it was made, so it was not imported.' };
    const d = { profile: null, settings: null, meta: null, ...f.data } as V1Data; for (const k of V1_STORES) if (!Array.isArray(d[k])) d[k] = [];
    const { data, report } = convertV1(d, now, 'file');
    return report.problems.length ? { ok: false, error: `The backup did not convert cleanly (${report.problems[0]}). Nothing was changed.` } : { ok: true, data, kind: 'v1', report, dropped: 0 };
  }
  if (f.format !== FORMAT) return { ok: false, error: 'This is not a workout backup.' };
  if (!(f.schema <= SCHEMA)) return { ok: false, error: 'This backup is from a newer version than this app can read. Update the app first.' };
  if (checksum(f.data) !== f.checksum) return { ok: false, error: 'This backup was changed or damaged after it was made, so it was not imported.' };
  return { ok: true, kind: 'v2', ...sanitize(f.data, now) };
}
