import { addDays, shortDay, weekday, WEEKDAYS } from '../../src/domain/util';
import { opener, said } from '../../src/coach/choose';
import { changes, debrief, headline, question, reaction } from '../../src/coach/moments';
import { track } from '../../src/engine/commit';
import { LIB, run, START, type Athlete } from './athlete';

export interface Entry { day: string; where: 'open' | 'set' | 'finish' | 'next' | 'week' | 'ask'; type: string; text: string; why: string[] }
/** Everything the coach would have shown one simulated athlete, in order. */
export function transcript(a: Athlete, seed: string, weeks = 12): Entry[] {
  const out: Entry[] = []; let shown = 0, shownDay = '';
  const setup = (d: Parameters<NonNullable<Athlete['setup']>>[0]) => { a.setup?.(d); d.commitments.push({ id: 'c1', title: '12 pull-ups', metric: 'reps', exerciseId: 'pull-up', value: 12, by: addDays(START, 77), madeOn: START, status: 'active', history: [] }); };
  run({ ...a, setup }, seed, weeks, undefined, {
    morning: (d, today) => {
      const l = opener(d, LIB, today, 18); if (l) { d.coach = said(d.coach, l, today, 'open'); out.push({ day: today, where: 'open', type: l.type, text: l.text, why: l.why }); }
      if (weekday(today) === 1) { const w = debrief(d, LIB, today); if (w) { d.coach = { ...d.coach, said: [...d.coach.said, ...w.used.map((id) => ({ id, type: 'week:debrief', day: today, text: id, head: '' }))] }; out.push({ day: today, where: 'week', type: 'debrief', text: [...w.paras, w.question].join(' '), why: [] }); } }
      const q = question(d, LIB, today); if (q) { d.coach = { ...d.coach, asked: { ...d.coach.asked, [q.id]: today }, answers: { ...d.coach.answers, [q.id]: { value: q.options[0].label, day: today } } }; out.push({ day: today, where: 'ask', type: q.id.split(':')[0], text: q.text, why: q.why }); }
      for (const g of d.commitments) if (g.status === 'active' && track(d, g, today).odds === 'done') { g.status = 'met'; g.closedOn = today; }
    },
    set: (d, s, id, today) => { if (shownDay !== today) { shown = 0; shownDay = today; } if (shown >= 2) return; const r = reaction(d, LIB, s, id, today); if (r) { shown++; d.coach = said(d.coach, r, today, 'set'); out.push({ day: today, where: 'set', type: r.type, text: r.text, why: r.why }); } },
    after: (d, s) => { const h = headline(d, LIB, s); d.coach = said(d.coach, { id: h.kind, type: h.kind, text: h.title }, s.day, 'finish'); out.push({ day: s.day, where: 'finish', type: 'headline', text: `${h.title} / ${h.detail}`, why: h.why }); const c = changes({ ...d, sessions: d.sessions }, LIB, s); if (c.length) out.push({ day: s.day, where: 'next', type: 'next', text: c.map((x) => `${x.name}: ${x.text}`).join('; '), why: c.map((x) => x.reason) }); },
  });
  return out;
}
export const print = (e: Entry[]) => e.map((x) => `${WEEKDAYS[weekday(x.day)].slice(0, 3)} ${shortDay(x.day).padEnd(6)} ${x.where.padEnd(6)} ${x.type.padEnd(14)} ${x.text}`).join('\n');
