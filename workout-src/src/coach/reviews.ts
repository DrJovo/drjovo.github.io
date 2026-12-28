import type { AppData } from '../domain/types';
import { addDays, diffDays, shortDay } from '../domain/util';
import { toUnit, usesLoad } from '../domain/units';
import { exOf, type Lib } from '../engine/lib';
import { strengthPoints } from '../engine/trends';
import { cap, count, list, lower, word } from './words';

export interface Review { title: string; paras: string[] }
const good = (d: AppData, from: string, to: string) => d.sessions.filter((s) => s.day >= from && s.day < to && !s.suspicious);
/** First and last estimate of each lift inside a period, biggest change first. Three sessions at least. */
function moved(d: AppData, lib: Lib, from: string, to: string) {
  const u = d.settings.units, ids = [...new Set(good(d, from, to).flatMap((s) => s.exercises.map((e) => e.exerciseId)))];
  return ids.flatMap((id) => { const ex = exOf(lib, id), p = strengthPoints(d, lib, id).filter((x) => x.day >= from && x.day < to); if (p.length < 3 || ex.loading === 'assisted') return []; const load = usesLoad(ex), n = (v: number) => Math.round(load ? toUnit(v, u) : v), a = n(p[0].v), b = n(p.at(-1)!.v); return [{ name: lower(ex.name), a, b, by: b / a - 1, unit: load ? ` ${u}` : ex.measurement === 'hold' ? ' s' : ' reps' }]; }).sort((x, y) => y.by - x.by);
}
/** When a block has just ended: what worked, what did not, what is different now. Shown for two weeks. */
export function blockReview(d: AppData, lib: Lib, today: string): Review | null {
  const e = d.events.filter((x) => x.type === 'block' && x.data).at(-1); if (!e || !d.plan || diffDays(today, e.day) > 14) return null;
  const { from, to, had, stalled } = e.data as { from: string; to: string; had: string[]; stalled: string[] }, n = good(d, from, to).length, m = moved(d, lib, from, to), up = m.filter((x) => x.by >= 0.02).slice(0, 2), now = [...new Set(d.plan.templates.flatMap((t) => t.slots.map((s) => s.exerciseId)))], name = (id: string) => lower(exOf(lib, id).name), fresh = now.filter((x) => !had.includes(x)), gone = had.filter((x) => !now.includes(x));
  const paras = [`${cap(count(n, 'session'))} between ${shortDay(from)} and ${shortDay(to)}.${up.length ? ` What worked: ${up.map((x) => `${x.name} went from about ${x.a} to ${x.b}${x.unit}`).join(', and ')}.` : m.length ? ' No lift moved clearly.' : ' Too little of any one lift to say what moved.'}`];
  if (stalled.length) paras.push(`What stalled: ${list(stalled.slice(0, 3).map(name))}. ${stalled.length === 1 ? 'It sits' : 'They sit'} out this block, and a close relative takes the place.`);
  paras.push(fresh.length ? `New in this block: ${list(fresh.slice(0, 4).map(name))}${gone.length ? `. Out for now: ${list(gone.slice(0, 4).map(name))}` : ''}.` : 'The exercises stay the same in this block.');
  return { title: 'The last block', paras };
}
/** The month before, in the first ten days of a new one. */
export function monthReview(d: AppData, lib: Lib, today: string): Review | null {
  if (+today.slice(8) > 10) return null; const to = `${today.slice(0, 7)}-01`, from = `${addDays(to, -1).slice(0, 7)}-01`, before = `${addDays(from, -1).slice(0, 7)}-01`, now = good(d, from, to), prev = good(d, before, from); if (now.length < 4) return null;
  const m = moved(d, lib, from, to), up = m.filter((x) => x.by >= 0.02)[0], down = m.filter((x) => x.by <= -0.03).at(-1), hurt = [...new Set(now.flatMap((s) => s.exercises.filter((e) => e.pain).map((e) => lower(exOf(lib, e.exerciseId).name))))], days = new Set(now.map((s) => s.day)).size;
  const paras = [`${cap(count(now.length, 'session'))} on ${count(days, 'day')}.${prev.length ? now.length > prev.length ? ` The month before had ${word(prev.length)}.` : now.length < prev.length ? ` Fewer than the ${word(prev.length)} of the month before.` : ' The same as the month before.' : ''}`];
  if (up) paras.push(`The biggest move was ${up.name}, from about ${up.a} to ${up.b}${up.unit}.${down ? ` ${cap(down.name)} went the other way, ${down.a} to ${down.b}${down.unit}.` : ''}`); else paras.push('No lift moved clearly. That is common once the first months are over.');
  if (hurt.length) paras.push(`Pain came up on ${list(hurt.slice(0, 3))}. If one of them keeps coming back, have it looked at.`);
  return { title: `The month from ${shortDay(from)}`, paras };
}
