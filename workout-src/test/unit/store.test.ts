import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { makeBackup, readBackup } from '../../src/store/backup';
import { boot, DB, openDb, readV1, saveSnapshot, listSnapshots, UpgradeError, WAL, writeChanges } from '../../src/store/db';
import { convertV1, V1_ACTIVE, V1_DB, V1_FORMAT, V1_STORES, v1Checksum, type V1Data } from '../../src/store/migrate';
import { emptyData } from '../../src/store/defaults';
import { checksum } from '../../src/domain/util';
import { v1Fixture } from './v1-fixture';

const NOW = '2026-12-28T20:00:00.000Z', PKG = process.env.WORKOUT_PACKAGE ?? '';
const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
const seedV1 = (d: V1Data) => new Promise<void>((ok) => {
  const r = indexedDB.open(V1_DB, 3);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); for (const s of V1_STORES) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { const t = r.result.transaction(['kv', ...V1_STORES], 'readwrite'); for (const k of ['profile', 'settings', 'meta'] as const) t.objectStore('kv').put(d[k], k); for (const s of V1_STORES) for (const x of d[s]) t.objectStore(s).put(x); t.oncomplete = () => { r.result.close(); ok(); }; };
});
beforeEach(() => { (globalThis as any).indexedDB = new IDBFactory(); mem.clear(); });

describe('converting v1', () => {
  const { data, report } = convertV1(v1Fixture(), NOW, 'device');
  it('keeps every session, set and rep', () => { expect(report.problems).toEqual([]); expect(report).toMatchObject({ sessions: 2, sets: 7, reps: 36, firstDay: '2026-10-05', lastDay: '2026-10-08' }); });
  it('marks an effort equal to its target as a possible default', () => { const s = data.sessions[0].exercises[0].sets; expect(s[1].rirSource).toBe('v1-maybe-default'); expect(s[2].rirSource).toBe('v1'); expect(s[3]).toMatchObject({ done: false, rir: null }); expect(s[3].reps).toBeUndefined(); });
  it('flags a session that was too fast to be real', () => { expect(data.sessions[1].suspicious).toBe(true); expect(data.sessions[0].suspicious).toBeUndefined(); });
  it('carries pain on to the sets', () => { const e = data.sessions[1].exercises[1]; expect(e.pain?.level).toBe(2); expect(e.sets[0].quality).toBe('pain'); });
  it('turns dated goals into commitments and the rest into weights', () => { expect(data.commitments).toHaveLength(1); expect(data.commitments[0]).toMatchObject({ exerciseId: 'pull-up', value: 10, by: '2027-03-01' }); expect(data.profile.goals).toEqual([{ id: 'strength', kind: 'strength', weight: 4 }]); });
  it('archives the raw rows', () => { expect(data.archive.find((a) => a.id === 'v1:sessions')?.rows).toHaveLength(2); });
  it('notices when a conversion loses something', () => { const v = v1Fixture(); v.sessions.push({ ...v.sessions[0], id: 's3', exercises: [{ exerciseId: 'dip', sets: [{ done: true, actual: { reps: 5 } }] }] }); v.bodyweights.push({ id: 'bad', date: 'nope', kg: 80 }); expect(convertV1(v, NOW, 'device').report.problems.join()).toMatch(/weights/); });
  it('survives damaged rows', () => { const v = v1Fixture(); (v.sessions[0] as any).exercises = null; (v.sessions[1] as any).exercises[0].sets[0].actual = { reps: 'x', load: NaN }; expect(() => convertV1(v, NOW, 'device')).not.toThrow(); });
});

describe('starting the app', () => {
  it('starts fresh without leaving an empty v1 database behind', async () => { const b = await boot(NOW); expect(b.how).toBe('fresh'); b.db.close(); expect((await indexedDB.databases()).map((d) => d.name)).toEqual([DB]); });
  it('upgrades once, leaves v1 untouched, and loads normally after that', async () => {
    await seedV1(v1Fixture()); const before = checksum(await readV1());
    const a = await boot(NOW); expect(a.how).toBe('upgraded'); expect(a.data.sessions).toHaveLength(2); a.db.close();
    const b = await boot(NOW); expect(b.how).toBe('loaded'); expect(b.data.sessions).toEqual(a.data.sessions); expect(checksum(await readV1())).toBe(before);
  });
  it('is not confused by being killed before the save', async () => { await seedV1(v1Fixture()); (await openDb()).close(); const b = await boot(NOW); expect(b.how).toBe('upgraded'); expect(b.data.sessions).toHaveLength(2); });
  it('carries over the unfinished workout', async () => {
    const v = v1Fixture(), live = { ...v.sessions[0], id: 'live', status: 'in_progress', date: '2026-12-28', startedAt: '2026-12-28T19:30:00.000Z' }; v.sessions.push(live);
    await seedV1(v); mem.set(V1_ACTIVE, JSON.stringify(live)); const b = await boot(NOW);
    expect(b.data.sessions).toHaveLength(2); expect(b.data.active?.session.id).toBe('live'); expect(b.data.active?.session.exercises[0].sets.filter((s) => s.done)).toHaveLength(3); expect(b.data.active?.at).toBe(0);
  });
  it('refuses an upgrade that does not add up and writes nothing', async () => { const v = v1Fixture(); v.bodyweights.push({ id: 'bad', date: 'nope', kg: 1 }); await seedV1(v); await expect(boot(NOW)).rejects.toBeInstanceOf(UpgradeError); const db = await openDb(); expect(await new Promise((ok) => { const r = db.transaction('kv').objectStore('kv').count(); r.onsuccess = () => ok(r.result); })).toBe(0); });
  it('prefers the newer copy of a workout in progress', async () => {
    const b = await boot(NOW), s = convertV1(v1Fixture(), NOW, 'device').data.sessions[0], act = { session: s, at: 0, phase: 'set', startedMs: 0, updatedAt: 5, undo: [] };
    await writeChanges(b.db, [{ set: 'meta', value: b.data.meta }, { set: 'active', value: act }]); mem.set(WAL, JSON.stringify({ ...act, at: 3, updatedAt: 9 })); b.db.close(); expect((await boot(NOW)).data.active?.at).toBe(3);
  });
  it('keeps the last five safety copies', async () => { const b = await boot(NOW); for (let i = 0; i < 8; i++) await saveSnapshot(b.db, b.data, 'test', `2026-01-0${i + 1}`); const l = await listSnapshots(b.db); expect(l).toHaveLength(5); expect(l[0].id).toBe('2026-01-08'); });
});

describe('backups', () => {
  const full = convertV1(v1Fixture(), NOW, 'device').data;
  it('round-trips exactly', () => { const r = readBackup(JSON.stringify(makeBackup(full, '2', NOW)), NOW); expect(r.ok && r.data).toEqual(full); });
  it('refuses damaged, foreign and newer files', () => {
    const b = makeBackup(full, '2', NOW), bad = (x: unknown) => { const r = readBackup(typeof x === 'string' ? x : JSON.stringify(x), NOW); return r.ok ? 'ok' : r.error; };
    expect(bad('{"a"')).toMatch(/damaged/); expect(bad({ hello: 1 })).toMatch(/not a workout/); expect(bad({ ...b, schema: 9 })).toMatch(/newer/); expect(bad({ ...b, data: { ...b.data, weights: [] } })).toMatch(/changed or damaged/);
    expect(bad({ format: V1_FORMAT, schemaVersion: 4, data: {} })).toMatch(/newer/); expect(bad({ format: V1_FORMAT, schemaVersion: 3, checksum: 'x', data: v1Fixture() })).toMatch(/damaged/);
  });
  it('drops malformed rows instead of trusting them', () => { const d = { ...emptyData(NOW), sessions: [{ id: 'x', day: '2026-01-01', startedAt: NOW, exercises: [{ exerciseId: 'dip', sets: [{ target: {}, reps: -4, rir: null }] }] }] }; const r = readBackup(JSON.stringify({ format: 'workout-v2-backup', schema: 4, checksum: checksum(d), data: d }), NOW); expect(r).toMatchObject({ ok: true, dropped: 1 }); });
  it('reads a v1 file through the same path', () => { const d = v1Fixture(); const r = readBackup(JSON.stringify({ format: V1_FORMAT, schemaVersion: 3, checksum: v1Checksum(d), data: d }), NOW); expect(r.ok && r.kind).toBe('v1'); });
  it.skipIf(!existsSync(`${PKG}/reference/sample-backup-v3.json`))('reads a real export from v1', () => {
    const text = readFileSync(`${PKG}/reference/sample-backup-v3.json`, 'utf8'), raw = JSON.parse(text).data, r = readBackup(text, NOW); if (!r.ok) throw new Error(r.error);
    expect(r.data.sessions).toHaveLength(37); expect(r.report?.sets).toBe(566); expect(r.report?.problems).toEqual([]); expect(r.data.injuries).toHaveLength(2); expect(r.data.events).toHaveLength(81);
    expect(r.report?.reps).toBe(raw.sessions.flatMap((s: any) => s.exercises.flatMap((e: any) => e.sets)).filter((s: any) => s.kind !== 'warmup').reduce((a: number, s: any) => a + (s.actual.reps ?? 0), 0));
  });
});
describe('clearing workouts', () => {
  it('removes everything logged, keeps everything he set up, and calls no earlier day missed', async () => {
    const { clearWorkouts } = await import('../../src/store/clear'); const { world, mkSession, mkLog, lib, T } = await import('./helpers'); const { makePlan } = await import('../../src/engine/planner'); const { repairWeek } = await import('../../src/engine/week'); const { buildSession } = await import('../../src/engine/session');
    const d = world([mkSession(3, [mkLog('bench-press', [{ lb: 135, reps: 5, rir: 2 }])])]); d.profile = { ...d.profile, days: [0, 1, 2, 3, 4, 5, 6], bans: ['deadlift'] }; d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: d.sessions, today: '2027-01-04', id: 'p' }); d.weights = [{ id: 'w', day: T, kg: 75 } as never]; d.injuries = [{ id: 'i', region: 'calf', status: 'active', checks: [], startedOn: T } as never]; d.marks = [{ id: 'm' } as never]; d.archive = [{ id: 'v1:sessions', rows: [1] }];
    const before = JSON.stringify(d), c = clearWorkouts(d, T, `${T}T12:00:00.000Z`);
    expect(JSON.stringify(d)).toBe(before); for (const k of ['sessions', 'forecasts', 'events', 'marks', 'checkins', 'archive'] as const) expect(c[k]).toEqual([]);
    expect(c.profile).toEqual(d.profile); expect(c.weights).toEqual(d.weights); expect(c.injuries).toEqual(d.injuries); expect(c.plan!.templates).toEqual(d.plan.templates); expect(repairWeek(c, lib, T)).toBeNull(); expect(buildSession(c, lib, T, c.plan!.templates[0].id, `${T}T12:00:00.000Z`).session.exercises.every((e) => e.rx!.action === 'start' || e.rx!.evidence.length === 0)).toBe(true);
  });
});
