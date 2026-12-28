import { useMemo, useState } from 'preact/hooks';
import { showAmount } from '../domain/units';
import { addDays, longDay, shortDay } from '../domain/util';
import { changes, headline, question } from '../coach/moments';
import { lower, on } from '../coach/words';
import { exOf } from '../engine/lib';
import { nextPlanned } from '../engine/week';
import { Page, Pick, Row, Toast, Txt, Why } from './parts';
import { go, store, useStore } from './store';

export function Summary({ id }: { id: string }) {
  const s = useStore(), x = s.data.sessions.find((q) => q.id === id), [why, setWhy] = useState(false), u = s.data.settings.units, today = s.today();
  const h = useMemo(() => (x ? headline(s.data, s.lib, x) : null), [id, s.data.sessions]), next = useMemo(() => (x && x.day === today ? changes(s.data, s.lib, x).slice(0, 3) : []), [id]), q = x?.day === today ? question(s.data, s.lib, today) : null, up = nextPlanned(s.data, addDays(today, 1));
  if (!x || !h) return <Page title="That session is gone" back="#/progress" />; const fs = s.data.forecasts.filter((f) => f.sessionId === id && f.actual != null), work = x.exercises.filter((e) => e.sets.some((z) => z.done && z.kind === 'work')), fresh = x.day === today;
  return <Page title={<span class="done-mark" style={{ display: 'block' }}>{x.headline?.title ?? h.title}</span>} label={longDay(x.day)} right={<a href={fresh ? '#/today' : '#/progress'}>Close</a>} deck={fresh ? up ? <><p class="say">Next is {lower(up.template.name)}, {on(up.day, today)}.</p><button class="go" onClick={() => go('#/book')}>{s.data.booking ? 'Change the time' : 'Set a time for it'}</button><div class="acts"><a class="plain" href="#/today">Done</a></div></> : <a class="go" href="#/today">Done</a> : undefined}>
    <p class="gap-s" style={{ fontSize: '1.15rem' }}>{x.headline?.detail ?? h.detail}</p><button class="link" onClick={() => setWhy(true)}>Where this comes from</button>
    {fs.length > 0 && <section class="gap"><h2>What I expected</h2><table class="ledger gap-s"><tbody>{fs.map((f) => <tr><td style={{ width: 'auto' }}>{exOf(s.lib, f.exerciseId).name}</td><td>I said {f.reps}</td><td class="b">You did {f.actual}</td></tr>)}</tbody></table></section>}
    {next.length > 0 && <section class="gap"><h2>Next time</h2><ul class="rows gap-s">{next.map((c) => <Row title={c.name} sub={c.reason} right={c.text} />)}</ul></section>}
    {q && <section class="panel gap"><h2>{q.text}</h2><div class="gap-s"><Pick label={q.text} options={q.options.map((o) => [o.value, o.label] as [string, string])} onPick={(v) => { const c = store.data.coach; s.set('coach', { ...c, answers: { ...c.answers, [q.id]: { value: v, day: today } }, asked: { ...c.asked, [q.id]: today } }); s.say('Thanks. I’ll use that.'); }} /></div></section>}
    <section class="gap"><h2>What you did</h2><ul class="rows gap-s">{work.map((e) => { const ex = exOf(s.lib, e.exerciseId); return <Row title={ex.name} href={`#/ex/${ex.id}`} sub={[e.pain ? 'It hurt' : '', e.note ?? ''].filter(Boolean).join('. ') || undefined} right={e.sets.filter((z) => z.done && z.kind === 'work').map((z) => showAmount(z, ex, u)).filter((v, i, a) => a.indexOf(v) === i).join(', ')} />; })}</ul>
      <p class="mut sm gap-s">{x.minutes ? `${x.minutes} min` : ''}{x.effort ? `, effort ${x.effort} of 10` : ''}{x.suspicious ? '. Left out of your records, because the times don’t add up.' : ''}</p>{x.note && <p class="gap-s">{x.note}</p>}
      <button class="link" onClick={() => { s.del('sessions', x.id); go(fresh ? '#/today' : '#/progress'); s.say('Session deleted', () => s.put('sessions', x)); }}>Delete this session</button></section>
    {why && <Why text={h.detail} why={h.why.length ? h.why : [`Your session on ${shortDay(x.day)}`]} onClose={() => setWhy(false)} />}<Toast /></Page>;
}
/** A time, a place in the day and a first small thing. The calendar file does the reminding, since the app cannot. */
export function Book() {
  const s = useStore(), today = s.today(), up = nextPlanned(s.data, today), b = s.data.booking, usual = s.data.coach.answers['usual-time']?.value, [time, setTime] = useState(b?.time ?? (/^\d\d:\d\d$/.test(usual ?? '') ? usual! : '17:00')), [first, setFirst] = useState(b?.first ?? 'Put on my shoes');
  if (!up) return <Page title="Nothing planned" back="#/today"><p class="gap-s">There is no session in the next two weeks to book.</p></Page>;
  const save = () => s.set('booking', { day: up.day, time, first, madeOn: today });
  const ics = async () => { save(); const z = (n: number) => String(n).padStart(2, '0'), [hh, mm] = time.split(':').map(Number), d0 = up.day.replace(/-/g, ''), end = hh * 60 + mm + s.data.profile.minutes, stamp = s.stamp().replace(/[-:]|\.\d+/g, ''); const { shareFile } = await import('./device');
    await shareFile('workout.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//workout//EN', 'BEGIN:VEVENT', `UID:${d0}-${time.replace(':', '')}@workout`, `DTSTAMP:${stamp}`, `DTSTART:${d0}T${z(hh)}${z(mm)}00`, `DTEND:${d0}T${z(Math.min(23, Math.floor(end / 60)))}${z(end >= 1440 ? 59 : end % 60)}00`, `SUMMARY:${up.template.name}`, `DESCRIPTION:First: ${first.replace(/[,;\\]/g, ' ')}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', `DESCRIPTION:${up.template.name}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'), 'text/calendar'); go('#/today'); };
  return <Page title={`${up.template.name}, ${on(up.day, today)}`} back="#/today"><div class="stack gap-s"><Txt label="When" type="time" value={time} onInput={setTime} /><Txt label="First thing you do" value={first} onInput={setFirst} /><p class="mut sm">This app can’t send notifications. The calendar entry reminds you 15 minutes before.</p><button class="go" onClick={() => void ics()}>Add it to my calendar</button><button class="line" style={{ width: '100%' }} onClick={() => { save(); go('#/today'); }}>Only save it here</button>{b && <button class="link" onClick={() => { s.set('booking', null); go('#/today'); }}>Clear it</button>}</div></Page>;
}
