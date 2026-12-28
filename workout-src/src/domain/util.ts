import type { Day } from './types';

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const uniq = <T>(xs: T[]) => [...new Set(xs)];
export const by = <T>(f: (x: T) => number | string) => (a: T, b: T) => { const x = f(a), y = f(b); return x < y ? -1 : x > y ? 1 : 0; };

/** FNV-1a over UTF-16 units. v1 used the same hash for backups, so its files can be verified. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.keys(x).sort().reduce<Record<string, unknown>>((o, k) => { o[k] = (x as Record<string, unknown>)[k]; return o; }, {}) : x));
export const checksum = (v: unknown) => hash(stable(v)).toString(16).padStart(8, '0');

/** Reproducible randomness: same seed, same sequence. */
export function rng(seed: string | number): () => number {
  let a = typeof seed === 'number' ? seed >>> 0 : hash(seed);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const DAY = 86400000;
const ms = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
/** The local calendar day of a moment, in the time zone of the device. */
export const localDay = (t: Date): Day => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
/** The local calendar date of a stored moment. */
export const dayOf = (stamp: string): Day => localDay(new Date(stamp));
export const addDays = (d: Day, n: number): Day => { const t = new Date(ms(d) + n * DAY); return t.toISOString().slice(0, 10); };
export const diffDays = (a: Day, b: Day): number => Math.round((ms(a) - ms(b)) / DAY);
export const weekday = (d: Day): number => new Date(ms(d)).getUTCDay();
/** Monday of the week that holds the day. */
export const weekStart = (d: Day): Day => addDays(d, -((weekday(d) + 6) % 7));
export const isDay = (d: unknown): d is Day => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(ms(d));
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const shortDay = (d: Day) => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1].slice(0, 3)}`;
export const longDay = (d: Day) => `${WEEKDAYS[weekday(d)]} ${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}`;
