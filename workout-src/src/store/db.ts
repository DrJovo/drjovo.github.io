import { COLLECTIONS, SINGLES, type Active, type AppData, type Collection, type Single } from '../domain/types';
import { sanitize } from './backup';
import { convertV1, V1_ACTIVE, V1_DB, V1_STORES, type MigrationReport, type V1Data } from './migrate';

export const DB = 'workout-v2';
export const WAL = 'wm2.active';
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = () => no(t.error); t.onabort = () => no(t.error ?? new Error('Storage write was cancelled')); });

export function openDb(name = DB): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); for (const c of [...COLLECTIONS, 'snapshots']) r.result.createObjectStore(c, { keyPath: 'id' }); };
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => db.close(); ok(db); };
    r.onerror = () => no(r.error); r.onblocked = () => no(new Error('Another window is holding the database open. Close it and try again.'));
  });
}
export async function loadAll(db: IDBDatabase, now: string): Promise<{ data: AppData; empty: boolean; dropped: number }> {
  const t = db.transaction(['kv', ...COLLECTIONS]), raw: Record<string, unknown> = {};
  await Promise.all([...SINGLES.map(async (k) => { raw[k] = await req(t.objectStore('kv').get(k)); }), ...COLLECTIONS.map(async (c) => { raw[c] = await req(t.objectStore(c).getAll()); })]);
  return { ...sanitize(raw, now), empty: raw.meta === undefined };
}
/** Replaces everything in one transaction: either all of it lands or none of it does. */
export async function writeAll(db: IDBDatabase, data: AppData): Promise<void> {
  const t = db.transaction(['kv', ...COLLECTIONS], 'readwrite'), end = done(t);
  for (const k of SINGLES) t.objectStore('kv').put(data[k] ?? null, k);
  for (const c of COLLECTIONS) { const s = t.objectStore(c); s.clear(); for (const r of data[c]) s.put(r); }
  await end;
}
export type Change = { set: Single; value: unknown } | { put: Collection; rec: { id: string } } | { del: Collection; id: string };
export async function writeChanges(db: IDBDatabase, changes: Change[]): Promise<void> {
  const t = db.transaction([...new Set(changes.map((c) => ('set' in c ? 'kv' : 'put' in c ? c.put : c.del)))], 'readwrite'), end = done(t);
  for (const c of changes) if ('set' in c) t.objectStore('kv').put(c.value ?? null, c.set); else if ('put' in c) t.objectStore(c.put).put(c.rec); else t.objectStore(c.del).delete(c.id);
  await end;
}
export interface Snapshot { id: string; at: string; why: string; data: AppData }
export async function saveSnapshot(db: IDBDatabase, data: AppData, why: string, at: string) {
  const t = db.transaction('snapshots', 'readwrite'), end = done(t), s = t.objectStore('snapshots');
  s.put({ id: at, at, why, data } satisfies Snapshot);
  const keys = (await req(s.getAllKeys())).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - 5))) s.delete(k);
  await end;
}
export async function dropSnapshots(db: IDBDatabase): Promise<void> { const t = db.transaction('snapshots', 'readwrite'), end = done(t); t.objectStore('snapshots').clear(); await end; }
export const listSnapshots = async (db: IDBDatabase): Promise<Snapshot[]> => (await req(db.transaction('snapshots').objectStore('snapshots').getAll())).reverse();

/** Reads v1 without ever changing it. Resolves null when there is no v1 data, and leaves no empty database behind. */
export async function readV1(): Promise<{ data: V1Data; active: unknown } | null> {
  const db = await new Promise<IDBDatabase | null>((ok, no) => {
    const r = indexedDB.open(V1_DB); let fresh = false;
    r.onupgradeneeded = () => { fresh = true; r.transaction!.abort(); };
    r.onsuccess = () => ok(r.result); r.onerror = (e) => { if (fresh) { e.preventDefault(); ok(null); } else no(r.error); };
  });
  if (!db) return null;
  try {
    if (!db.objectStoreNames.contains('kv')) return null;
    const names = V1_STORES.filter((s) => db.objectStoreNames.contains(s)), t = db.transaction(['kv', ...names], 'readonly');
    const out = { profile: null, settings: null, meta: null } as unknown as Record<string, unknown>;
    await Promise.all([...['profile', 'settings', 'meta'].map(async (k) => { out[k] = (await req(t.objectStore('kv').get(k))) ?? null; }), ...names.map(async (s) => { out[s] = await req(t.objectStore(s).getAll()); })]);
    for (const s of V1_STORES) out[s] ??= [];
    let active: unknown = null; try { active = JSON.parse(localStorage.getItem(V1_ACTIVE) ?? 'null'); } catch { /* unreadable: the finished sessions still move */ }
    const data = out as V1Data;
    return data.profile || data.sessions.length ? { data, active } : null;
  } finally { db.close(); }
}
export type Boot = { data: AppData; db: IDBDatabase; how: 'loaded' | 'fresh' | 'upgraded'; report?: MigrationReport; dropped: number };
/** Opens v2, upgrading from v1 the first time. Safe to repeat: the single final write is the only point of no return. */
export async function boot(now: string): Promise<Boot> {
  const db = await openDb(), cur = await loadAll(db, now);
  if (!cur.empty) { const w = readWal(); cur.data.active = newest(cur.data.active, w && cur.data.sessions.some((s) => s.id === w.session.id) ? null : w); return { data: cur.data, db, how: 'loaded', dropped: cur.dropped }; }
  const old = await readV1();
  if (!old) return { data: cur.data, db, how: 'fresh', dropped: 0 };
  const { data, report } = convertV1(old.data, now, 'device', old.active as Record<string, unknown> | null);
  if (report.problems.length) throw new UpgradeError(report.problems);
  await writeAll(db, data);
  const back = await loadAll(db, now);
  if (back.data.sessions.length !== data.sessions.length || back.dropped) { db.close(); await req(indexedDB.deleteDatabase(DB)); throw new UpgradeError(['The saved copy did not match']); }
  return { data: back.data, db, how: 'upgraded', report, dropped: 0 };
}
export class UpgradeError extends Error { constructor(public problems: string[]) { super(problems[0]); } }
export function writeWal(a: Active | null) { try { if (a) localStorage.setItem(WAL, JSON.stringify(a)); else localStorage.removeItem(WAL); } catch { /* the database copy still exists */ } }
export function readWal(): Active | null { try { const a = JSON.parse(localStorage.getItem(WAL) ?? 'null'); return a?.session?.exercises ? a : null; } catch { return null; } }
const newest = (a: Active | null, b: Active | null) => (!a ? b : !b ? a : b.updatedAt >= a.updatedAt ? b : a);
