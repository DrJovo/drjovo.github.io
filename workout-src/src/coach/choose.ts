import type { AppData, CoachState } from '../domain/types';
import { diffDays, hash } from '../domain/util';
import type { Lib } from '../engine/lib';
import { context, type Ctx } from './context';
import { lastHead } from './words';
import { OBSERVERS, type Observer, type Obs, type Purpose, type Style } from './observe';

export interface Line { id: string; type: string; style: Style; purpose: Purpose; text: string; why: string[]; action?: { label: string; go: string } }
const FORGET = 21, head = (t: string) => t.split(/\s+/).slice(0, 2).join(' ').toLowerCase();
const HALF = 45;
/** Share of openers of a style that were followed by a session. Starts even and fades toward even. */
export const styleRate = (s: CoachState, st: Style) => { const x = s.styles[st]; return x ? (x.hit + 2) / (x.hit + x.miss + 4) : 0.5; };
/** A line may be used when its exact words are 21 days old, its shape is 14 days old and it does not open like the previous one. */
function pick(ob: Observer, o: Obs, st: CoachState, today: string, seed: string): { text: string; i: number } | null {
  const recent = st.said.filter((x) => diffDays(today, x.day) < FORGET), prev = lastHead(st.said), order = o.lines.map((text, i) => ({ text, i, r: hash(`${seed}:${ob.type}:${i}`) })).sort((a, b) => a.r - b.r);
  return order.find(({ text, i }) => !recent.some((x) => x.text === text || (x.id === `${ob.type}#${i}` && diffDays(today, x.day) < 14)) && head(text) !== prev) ?? null;
}
const LIMIT = { quiet: 2.5, normal: 1.35, talkative: 0.9 };
/** Scores everything the observers noticed and returns one line, or null. Safety skips the contest. */
export function opener(d: AppData, lib: Lib, today: string, hour = 12, c: Ctx = context(d, lib, today, hour)): Line | null {
  const st = d.coach, already = st.said.find((x) => x.day === today && x.type.startsWith('open:')); let best: { s: number; line: Line } | null = null;
  for (const ob of OBSERVERS) {
    if (st.muted.includes(ob.type)) { if (ob.purpose !== 'warn') continue; }
    // He said a line like this was wrong. It rests for two months.
    const wrong = st.answers[`wrong:${ob.type}`]; if (wrong && ob.type !== 'stop' && diffDays(today, wrong.day) < 60) continue;
    let o: Obs | null; try { o = ob.run(c); } catch { continue; }
    if (!o || !o.lines.length) continue;
    const build = (text: string, i: number): Line => ({ id: `${ob.type}#${i}`, type: ob.type, style: ob.style, purpose: ob.purpose, text, why: o.why, ...(o.action ? { action: o.action } : {}) });
    if (ob.type === 'stop') return build(o.lines[0], 0);
    const last = st.said.filter((x) => x.type === `open:${ob.type}` && x.day !== today).at(-1), rest = last ? diffDays(today, last.day) : 99;
    // The line shown this morning stays put all day, unless its moment has passed.
    if (already?.type === `open:${ob.type}`) { const i = +already.id.split('#')[1]; if (o.lines[i] === already.text) return build(already.text, i); }
    if (rest < ob.cool) continue;
    const p = pick(ob, o, st, today, `${today}:${d.meta.createdAt}`); if (!p) continue;
    const s = o.strength + (styleRate(st, ob.style) - 0.5) * 1.6 + Math.min(0.5, rest / 60) - (rest < 4 ? 0.5 : 0) + (hash(`${today}:${ob.type}`) % 100) / 400 + (d.profile.push === 'relentless' && ob.purpose === 'challenge' ? 0.3 : d.profile.push === 'steady' && ob.purpose === 'challenge' ? -0.5 : 0);
    if (!best || s > best.s) best = { s, line: build(p.text, p.i) };
  }
  return best && best.s >= LIMIT[d.settings.talk] ? best.line : null;
}
/** Writes a line to the ledger so it is not said again soon. */
export function said(st: CoachState, l: Pick<Line, 'id' | 'type' | 'text'>, day: string, where: string): CoachState {
  if (st.said.some((x) => x.day === day && x.text === l.text)) return st;
  return { ...st, said: [...st.said.filter((x) => diffDays(day, x.day) < 60 && !(where === 'open' && x.day === day && x.type.startsWith('open:'))), { id: l.id, type: `${where}:${l.type}`, day, text: l.text, head: head(l.text) }] };
}
/** Did the opener lead to a session within half an hour? Old results fade, so the coach can change its mind. */
export function learn(st: CoachState, style: Style, hit: boolean): CoachState { const k = 0.5 ** (1 / HALF * 3), f = Object.fromEntries(Object.entries(st.styles).map(([a, v]) => [a, { hit: v.hit * k, miss: v.miss * k }])), x = f[style] ?? { hit: 0, miss: 0 }; return { ...st, styles: { ...f, [style]: hit ? { ...x, hit: x.hit + 1 } : { ...x, miss: x.miss + 1 } } }; }
