import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { Active, AppData, Collection, Ev, Exercise, ExerciseLog, Session, Single } from '../domain/types';
import { headline } from '../coach/moments';
import { addDays, localDay } from '../domain/util';
import { closeSession, renewPlan, rollBlock, settleForecasts } from '../engine/finish';
import { exOf, makeLib, type Lib } from '../engine/lib';
import { startActive } from '../engine/live';
import { prescribe, warmups } from '../engine/progress';
import { rxCtx, toLog, type Built } from '../engine/session';
import { makeBackup } from '../store/backup';
import { boot, loadAll, openDb, saveSnapshot, writeAll, writeChanges, writeWal, type Boot, type Change } from '../store/db';

declare const __APP__: string;
export const VERSION = __APP__;
type Row = { id: string };
/** The whole app state in memory, written through to the database. One instance, plain events. */
class Store {
  data!: AppData; lib!: Lib; base: Exercise[] = []; db: IDBDatabase | null = null; how: Boot['how'] = 'loaded'; report: Boot['report']; failed = ''; updateReady = false; apply?: () => void; toast: { text: string; undo?: () => void; at: number } | null = null;
  private subs = new Set<() => void>(); private queue: Change[] = []; private busy = false; private channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('wm2');
  now = () => Date.now(); stamp = () => new Date(this.now()).toISOString(); today = () => localDay(new Date(this.now()));

  async start() {
    const [b, lib] = await Promise.all([boot(this.stamp()), import('../content/library.json')]);
    this.data = b.data; this.db = b.db; this.how = b.how; this.report = b.report; this.base = lib.default as unknown as Exercise[]; this.relib();
    this.channel?.addEventListener('message', (e) => { if (e.data === 'changed') void this.reload(); });
    this.daily();
  }
  relib() { this.lib = makeLib(this.base, this.data.custom); }
  /** Housekeeping that must be true before anything is drawn: a finished block rolls into the next one. */
  daily() { const roll = !this.data.active && rollBlock(this.data, this.lib, this.today()); if (roll) { const old = this.data.plan!; this.set('plan', renewPlan(roll)); this.event('block', undefined, { from: old.blockStart, to: addDays(old.blockStart, old.blockWeeks * 7), had: [...new Set(old.templates.flatMap((t) => t.slots.map((x) => x.exerciseId)))], stalled: roll.avoid ?? [] }); } }
  private async reload() { if (this.busy || this.queue.length || !this.db) return; const r = await loadAll(this.db, this.stamp()); this.data = r.data; this.relib(); this.emit(); }
  subscribe(f: () => void) { this.subs.add(f); return () => void this.subs.delete(f); }
  emit() { for (const f of this.subs) f(); }
  say(text: string, undo?: () => void) { this.toast = { text, undo, at: this.now() }; this.emit(); }
  set<K extends Single>(k: K, v: AppData[K]) { this.data = { ...this.data, [k]: v }; if (k === 'active' && v) writeWal(v as Active); this.write({ set: k, value: v }); }
  put<K extends Collection>(k: K, ...recs: AppData[K][number][]) {
    let list = this.data[k] as Row[]; for (const r of recs as Row[]) { const i = list.findIndex((x) => x.id === r.id); list = i < 0 ? [...list, r] : list.map((x, j) => (j === i ? r : x)); this.write({ put: k, rec: r }); }
    this.data = { ...this.data, [k]: list }; if (k === 'custom') this.relib(); this.emit();
  }
  del(k: Collection, id: string) { this.data = { ...this.data, [k]: (this.data[k] as Row[]).filter((x) => x.id !== id) }; this.write({ del: k, id }); }
  event(type: string, ref?: string, data?: Record<string, unknown>) { const at = this.stamp(); this.put('events', { id: `${at}:${type}:${this.data.events.length}`, at, day: this.today(), type, ...(ref ? { ref } : {}), ...(data ? { data } : {}) } as Ev); }
  private write(c: Change) { this.queue.push(c); this.emit(); void this.flush(); }
  async flush() {
    if (this.busy || !this.db) return; this.busy = true;
    try { while (this.queue.length) { const batch = this.queue.splice(0); try { await writeChanges(this.db, batch); this.failed = ''; if (!this.data.active && !this.queue.length) writeWal(null); /* only once the finished session itself is stored */ } catch (e) { this.queue.unshift(...batch); try { this.db = await openDb(); await writeChanges(this.db, this.queue.splice(0)); this.failed = ''; } catch (e2) { this.failed = (e2 as Error).name === 'QuotaExceededError' ? 'This phone is out of storage. Export a backup now.' : `Could not save: ${(e as Error).message}`; this.emit(); break; } } } this.channel?.postMessage('changed'); } finally { this.busy = false; }
  }
  /** Swaps in a whole new data set after keeping a safety copy of the old one. */
  async replace(d: AppData, why: string) { await saveSnapshot(this.db!, this.data, why, this.stamp()); await writeAll(this.db!, d); writeWal(d.active); this.data = d; this.relib(); this.channel?.postMessage('changed'); this.emit(); }
  backup() { return JSON.stringify(makeBackup(this.data, VERSION, this.stamp())); }

  // Workout
  live(f: (a: Active, now: number) => Active) { if (this.data.active) this.set('active', f(this.data.active, this.now())); }
  begin(b: Built, o: { hardStop?: number } = {}) {
    const now = this.now(), a = startActive({ ...b.session, startedAt: new Date(now).toISOString() }, now, { drills: b.session.format === 'first' ? [] : b.drills, dropped: b.dropped, notes: b.notes, ...o });
    for (const e of a.session.exercises) if (e.rx?.forecast) { const l = e.sets.at(-1)!; this.put('forecasts', { id: `${a.session.id}:${e.exerciseId}`, day: a.session.day, sessionId: a.session.id, exerciseId: e.exerciseId, kg: l.target.kg ?? 0, ...e.rx.forecast }); }
    this.set('active', a); this.event('start', a.session.id); if (this.data.booking && this.data.booking.day <= this.today()) this.set('booking', null); location.hash = '#/live';
  }
  finish(o: { effort?: number; note?: string }): Session {
    const a = this.data.active!, done = closeSession(a.session, this.now(), a.startedMs, o), h = headline({ ...this.data, sessions: [...this.data.sessions, done] }, this.lib, done), s = { ...done, headline: { title: h.title, detail: h.detail } }; this.put('sessions', s);
    const settled = settleForecasts(this.data.forecasts, s); if (settled.length) this.put('forecasts', ...settled);
    this.set('active', null); this.event('finish', s.id); return s;
  }
  /** A log for an exercise added or swapped in during a session, prescribed like any other. */
  logFor(id: string, like?: ExerciseLog, session?: Session): ExerciseLog {
    const ex = exOf(this.lib, id), work = like?.sets.filter((x) => x.kind === 'work').length ?? 3, slot = { role: like?.role ?? ('accessory' as const), sets: Math.max(1, work), repRange: (like && like.repRange && ex.loading !== 'bodyweight' ? like.repRange : ex.repRange ?? [8, 12]) as [number, number], restSec: like?.restSec ?? 90 };
    const rx = prescribe(ex, slot, rxCtx(this.data, this.lib, this.today(), { deload: session?.deload })), key = `${session?.id ?? 'x'}:${id}:${this.now()}`;
    return toLog(ex, slot, rx, key, warmups(ex, rx.sets[0]?.kg ?? 0, this.data.settings, !!like));
  }
}
export const store = new Store();
if (import.meta.env.DEV) (globalThis as { store?: Store }).store = store;
export function useStore() { const [, tick] = useState(0); useLayoutEffect(() => { const f = () => tick((n) => n + 1); return store.subscribe(f); }, []); return store; }
/** Re-renders on a timer while mounted. Every value is computed from timestamps, so a missed tick loses nothing. */
export function useClock(ms: number, on = true) { const [, tick] = useState(0); useEffect(() => { if (!on) return; const f = () => tick((n) => n + 1), id = setInterval(f, ms); document.addEventListener('visibilitychange', f); return () => { clearInterval(id); document.removeEventListener('visibilitychange', f); }; }, [ms, on]); return store.now(); }
export const go = (hash: string) => { location.hash = hash; };
