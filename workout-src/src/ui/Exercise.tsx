import { useEffect, useState } from 'preact/hooks';
import type { Exercise, ExerciseText } from '../domain/types';
import { showAmount, showLoad, showNum, usesLoad } from '../domain/units';
import { shortDay } from '../domain/util';
import { topSet } from '../coach/context';
import { exOf, exposures, usable } from '../engine/lib';
import { NAMES } from '../engine/planner';
import { oneRm } from '../engine/strength';
import { Figure } from './Figure';
import { Page, Row } from './parts';
import { store, useStore } from './store';

let texts: Record<string, ExerciseText> | null = null;
export function useText(id: string): ExerciseText | null {
  const [t, set] = useState(texts?.[id] ?? null);
  useEffect(() => { let live = true; if (texts) { set(texts[id] ?? null); return; } void import('../content/library-text.json').then((m) => { texts = m.default as unknown as Record<string, ExerciseText>; if (live) set(texts[id] ?? null); }).catch(() => undefined); return () => { live = false; }; }, [id]);
  return t;
}
const names = (xs: string[]) => xs.map((m) => NAMES[m] ?? m.replace(/_/g, ' ')).join(', ');
/** What he needs between sets: how to set up, how to move, what to watch. */
export function HowTo({ ex }: { ex: Exercise }) {
  const t = useText(ex.id); if (!t) return <p class="mut">{ex.custom ? 'You added this one, so there are no notes for it.' : 'Loading the notes'}</p>;
  const part = (h: string, xs: string[] | undefined, ordered?: boolean) => xs?.length ? <><h3 class="gap-s">{h}</h3>{ordered ? <ol class="how">{xs.map((x) => <li>{x}</li>)}</ol> : <ul class="how">{xs.map((x) => <li>{x}</li>)}</ul>}</> : null;
  return <div><Figure ex={ex} />{part('Think about', t.cues.slice(0, 4))}{part('Set up', t.setup)}{part('Do it', t.steps, true)}{part('Common mistakes', t.mistakes)}{t.breathing && <><h3 class="gap-s">Breathing</h3><p>{t.breathing}</p></>}{part('Stay safe', t.safety)}</div>;
}
export function Line({ points, goal, label, fmt }: { points: { day: string; v: number }[]; goal?: number; label: string; fmt: (v: number) => string }) {
  if (points.length < 2) return null; const W = 340, H = 140, vs = points.map((p) => p.v).concat(goal ?? []), lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || hi * 0.1 || 1) * 0.12, t = (d: string) => Date.parse(d), t0 = t(points[0].day), t1 = t(points.at(-1)!.day);
  const x = (d: string) => 4 + ((t(d) - t0) / Math.max(1, t1 - t0)) * (W - 8), y = (v: number) => H - 22 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (H - 40), last = points.at(-1)!;
  return <figure><svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}. From ${fmt(points[0].v)} on ${shortDay(points[0].day)} to ${fmt(last.v)} on ${shortDay(last.day)}.`}>
    <line class="ax" x1="0" x2={W} y1={H - 20} y2={H - 20} />{goal != null && <><line class="goal" x1="0" x2={W} y1={y(goal)} y2={y(goal)} /><text x="0" y={y(goal) - 5}>{fmt(goal)}</text></>}
    <polyline class="ln" points={points.map((p) => `${x(p.day)},${y(p.v)}`).join(' ')} />{points.map((p) => <circle class="dot" cx={x(p.day)} cy={y(p.v)} r={p === last ? 5 : 3} />)}
    <text x="0" y={H - 5}>{shortDay(points[0].day)}</text><text x={W} y={H - 5} text-anchor="end">{shortDay(last.day)}</text><text x={W} y={Math.max(12, y(last.v) - 10)} text-anchor="end" style={{ fontWeight: 700 }}>{fmt(last.v)}</text>
  </svg><figcaption class="mut sm">{label}</figcaption></figure>;
}
export function ExercisePage({ id }: { id: string }) {
  const s = useStore(), ex = exOf(s.lib, id), u = s.data.settings.units, p = s.data.profile, hist = usable(exposures(s.data.sessions, id)), t = useText(id), loaded = usesLoad(ex);
  if (!s.lib.has(id)) return <Page title="Not in the library" back="#/explore"><p class="gap-s">This exercise is not here. It may have been a custom one from a backup.</p></Page>;
  const pts = hist.map((h) => { const b = topSet(h); return { day: h.day, v: loaded ? Math.max(...h.sets.filter((q) => q.kg && q.reps).map((q) => oneRm(q.kg!, q.reps! + (q.rir ?? 1))), 0) : b.reps ?? b.sec ?? 0 }; }).filter((x) => x.v > 0);
  const flip = (k: 'likes' | 'bans' | 'locks') => { const on = p[k].includes(id), next = { ...p, [k]: on ? p[k].filter((x) => x !== id) : [...p[k], id] }; if (!on && k === 'bans') { next.likes = next.likes.filter((x) => x !== id); next.locks = next.locks.filter((x) => x !== id); } if (!on && k !== 'bans') next.bans = next.bans.filter((x) => x !== id); s.set('profile', next); };
  const inPlan = s.data.plan?.templates.filter((q) => q.slots.some((z) => z.exerciseId === id)).map((q) => q.name) ?? [], other = [...ex.substitutes, ...ex.regressions, ...ex.progressions].filter((x) => s.lib.has(x));
  return <Page title={ex.name} back="javascript:history.back()" right={<span class="mut sm">{names(ex.primary)}</span>}>
    {t && <p class="gap-s">{t.description}</p>}
    <div class="seg gap-s" role="group" aria-label="How you feel about it"><button aria-pressed={p.likes.includes(id)} onClick={() => flip('likes')}>I like it</button><button aria-pressed={p.locks.includes(id)} onClick={() => flip('locks')}>Always keep</button><button aria-pressed={p.bans.includes(id)} onClick={() => flip('bans')}>Never plan</button></div>
    {inPlan.length > 0 && <p class="mut sm gap-s">In your plan: {inPlan.join(', ')}</p>}
    {hist.length > 0 && <section class="gap"><h2>Your history</h2>{pts.length > 2 && <Line points={pts.slice(-24)} label={loaded ? 'Estimated best single, from your work sets' : ex.measurement === 'hold' || ex.measurement === 'timed' ? 'Longest set, seconds' : 'Best set, reps'} fmt={(v) => (loaded ? `${showNum(Math.round(v), u)} ${u}` : String(v))} />}
      <table class="ledger gap-s"><tbody>{hist.slice(-6).reverse().map((h) => <tr><td>{shortDay(h.day)}</td><td>{h.sets.map((q) => showAmount(q, ex, u)).filter((x, i, a) => a.indexOf(x) === i).join(', ')}</td><td>{h.sets.length} sets</td></tr>)}</tbody></table>{loaded && <p class="mut sm gap-s">Heaviest set: {showLoad(Math.max(...hist.map((h) => topSet(h).kg ?? 0)), u, ex)}</p>}</section>}
    <section class="gap"><h2>How to do it</h2><HowTo ex={ex} /></section>
    {other.length > 0 && <section class="gap"><h2>Close relatives</h2><ul class="rows gap-s">{[...new Set(other)].slice(0, 8).map((x) => <Row title={exOf(s.lib, x).name} sub={ex.progressions.includes(x) ? 'Harder' : ex.regressions.includes(x) ? 'Easier' : 'Instead'} href={`#/ex/${x}`} />)}</ul></section>}
  </Page>;
}
export { store };
