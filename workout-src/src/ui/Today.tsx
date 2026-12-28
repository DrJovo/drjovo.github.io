import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CheckIn } from '../domain/types';
import { setsOf } from '../domain/units';
import { addDays, diffDays, longDay } from '../domain/util';
import { jumpedYesterday, setback, way } from '../engine/returning';
import { REMIND, unsaved } from '../store/safety';
import { learn, opener, said } from '../coach/choose';
import { applyAnswer } from '../coach/answer';
import { question } from '../coach/moments';
import { list, lower, on } from '../coach/words';
import { exOf } from '../engine/lib';
import { nextPlanned, plannedFor, repairWeek, sessionsOn, awayOn } from '../engine/week';
import { activeInjury, buildSession, checkinOn, trainingStop, type BuildOpts } from '../engine/session';
import { Go, Page, Pick, Row, Sheet, Toast, Why } from './parts';
import { go, store, useStore } from './store';

const STOPS = { warning: ['Do not train today', 'Chest pain, fainting or breathlessness that is out of proportion needs a doctor, now if it is happening now. The plan will wait.'], fever: ['No training with a fever', 'Rest until you have been free of it for a day, then come back lighter. Nothing is lost.'] } as const;
export function Today() {
  const s = useStore(), today = s.today(), d = s.data, [sheet, setSheet] = useState<null | 'why' | 'easier' | 'feel' | 'time'>(location.hash === '#/easier' ? 'easier' : null), [opts, setOpts] = useState<BuildOpts>({}), spoken = useRef<ReturnType<typeof opener>>(null);
  const done = sessionsOn(d.sessions, today), planned = plannedFor(d, today), next = nextPlanned(d, today), stop = trainingStop(d, today), away = awayOn(d.away, today), rep = useMemo(() => repairWeek(d, s.lib, today), [d.sessions, d.plan, d.events.length, today]), inj = activeInjury(d);
  const line = useMemo(() => (spoken.current ??= opener(d, s.lib, today, new Date(s.now()).getHours())), [today, done.length, d.coach.answers, d.coach.muted]);
  useEffect(() => { if (line && !d.coach.said.some((x) => x.day === today && x.text === line.text)) s.set('coach', { ...said(d.coach, line, today, 'open'), pending: { style: line.style, at: s.stamp(), day: today } }); }, [line?.text]);
  const t = planned && !done.some((x) => x.templateId === planned.id) ? planned : null, built = useMemo(() => (t && d.plan ? buildSession(d, s.lib, today, t.id, s.stamp(), opts) : null), [t?.id, d.plan, d.sessions, d.checkins, d.injuries, d.profile, d.settings, opts]);
  const start = (o: BuildOpts = {}, id = t?.id) => { if (!id || !d.plan) return; if (d.coach.pending) { const { pending, ...c } = d.coach; if (Date.parse(s.stamp()) - Date.parse(pending.at) < 9e5) s.set('coach', learn(c, pending.style as Parameters<typeof learn>[1], true)); } s.begin(buildSession(d, s.lib, today, id, s.stamp(), { ...opts, ...o })); };
  const feel = checkinOn(d, today), setFeel = (f: CheckIn['feel'], more: Partial<CheckIn> = {}) => s.put('checkins', { id: `c:${today}`, day: today, at: s.stamp(), feel: f, ...more }), place = d.profile.places.find((p) => p.id === (opts.placeId ?? away?.placeId ?? d.profile.placeId)), q = d.active ? null : question(d, s.lib, today);
  const rest = () => { const before = d.plan!, free = [1, 2, 3, 4, 5, 6].map((n) => addDays(today, n)).find((x) => !plannedFor(d, x) && !awayOn(d.away, x)); s.set('plan', { ...before, moves: { ...before.moves, [today]: null, ...(free ? { [free]: t!.id } : {}) } }); s.event('rest', t!.id); s.say(free ? `Rest today. ${t!.name} moves to ${on(free, today).replace(/^on /, '')}.` : 'Rest today. The rest of the week stays as it is.', () => s.set('plan', before)); }, alone = unsaved(d);
  const profile = <a href="#/me" aria-label="You and your settings">You</a>, say = line && <button class="say" onClick={() => setSheet('why')}>{line.text}</button>;
  const later = next && next.day !== today ? next : nextPlanned(d, addOne(today));

  if (stop) return <Page tab="today" title={STOPS[stop][0]} right={profile} label={longDay(today)}><p class="gap-s">{STOPS[stop][1]}</p><div class="gap-s"><button class="line" onClick={() => s.del('checkins', feel!.id)}>That was a mistake</button></div></Page>;
  if (!d.plan) return <Page tab="today" title="No plan yet" right={profile} label={longDay(today)} deck={<><Go onClick={() => go('#/start')}>Make a plan</Go><div class="acts"><a class="plain" href="#/explore">Just train something</a></div></>}><p class="gap-s">Answer a few questions and you get a week that fits your days, your equipment and what you like.</p></Page>;
  const body = built && t ? <>
    <p class="gap-s"><button class="link" style={{ marginRight: '16px' }} onClick={() => setSheet('time')}>{built.minutes} min</button><button class="link" onClick={() => setSheet('time')}>{place?.name}</button></p>
    <span class="rail" aria-hidden="true">{built.session.exercises.map((e) => <i style={{ flex: e.sets.length }} />)}</span>
    <ul class="rows">{built.session.exercises.map((e) => { const ex = exOf(s.lib, e.exerciseId), w = e.sets.filter((x) => x.kind === 'work'); return <Row title={ex.name} href={`#/ex/${ex.id}`} right={<span class="mut">{setsOf(w.length, w[0].target, ex, d.settings.units)}</span>} />; })}</ul>
    {built.notes.map((n) => <p class="sm gap-s">{n}</p>)}{built.dropped.length > 0 && <p class="mut sm gap-s">Left out to fit: {list(built.dropped.map(lower))}.</p>}
  </> : null;
  const title = done.length && !t ? 'Done for today' : t ? t.name : away?.kind === 'sick' ? 'Get well' : 'Rest day';
  return <Page tab="today" title={title} right={profile} label={longDay(today)} deck={<>{say}
    {t ? <><Go big onClick={() => start()}>Start</Go><div class="acts"><button class="plain" onClick={() => setSheet('easier')}>Make it easier to start</button><button class="plain" onClick={() => setSheet('feel')}>{feel ? feel.feel === 'rough' ? 'Feeling rough' : `Feeling ${feel.feel}` : 'Not feeling right?'}</button></div></>
      : later ? <div class="acts" style={{ marginBottom: '8px' }}><button class="line" onClick={() => start({}, later.template.id)}>{done.length ? 'Train again' : `Do ${lower(later.template.name)} now`}</button><a class="line" style={{ marginLeft: '8px' }} href="#/explore/quick/mobility">Ten minutes of mobility</a></div> : <Go onClick={() => go('#/explore')}>Train something</Go>}</>}>
    {body}
    {!t && done.map((x) => <p class="gap-s"><a class="link" href={`#/summary/${x.id}`}>{x.headline?.title ?? x.name}</a></p>)}
    {!t && later && <p class="gap-s">Next is {lower(later.template.name)}, {on(later.day, today)}{d.booking && d.booking.day >= today ? ` at ${d.booking.time}. First thing: ${lower(d.booking.first)}` : ''}.</p>}
    {rep && <section class="panel gap"><h2>{rep.name} was missed</h2><p class="gap-s">{rep.to ? `Move it to ${on(rep.to, today).replace(/^on /, '')}? ${rep.reason}` : `Best let it go. ${rep.reason}`}</p><div class="between gap-s" style={{ justifyContent: 'flex-start' }}>{rep.to && <button class="line" onClick={() => { const before = d.plan!; s.set('plan', { ...before, moves: { ...before.moves, ...rep.moves } }); s.event('repair', rep.missed, { to: rep.to }); s.say('Moved', () => s.set('plan', before)); }}>Move it</button>}<button class="line" onClick={() => { s.event('repair', rep.missed, { to: null }); }}>Let it go</button></div></section>}
    {inj && <InjuryCard id={inj.id} />}{alone >= REMIND && !s.data.active && <ul class="rows gap"><Row title={`${alone} sessions are only on this phone`} right={<span class="acc b">Back up</span>} href="#/me/data" /></ul>}{s.updateReady && !s.data.active && <ul class="rows gap"><Row title="A new version is ready" sub="It takes a second. Your data stays." right={<span class="acc b">Update</span>} onClick={() => s.apply?.()} /></ul>}
    {q && !rep && <section class="panel gap"><h2>{q.text}</h2><div class="gap-s"><Pick label={q.text} options={q.options.map((o) => [o.value, o.label] as [string, string])} onPick={(v) => reply(q.id, v)} /></div></section>}
    {sheet === 'why' && line && <Why text={line.text} why={line.why} onClose={() => setSheet(null)} extra={<div class="stack gap-s">{line.action && <a class="go" href={line.action.go} onClick={() => setSheet(null)}>{line.action.label}</a>}{line.purpose !== 'warn' && <button class="line" style={{ width: '100%' }} onClick={() => { const c = store.data.coach; spoken.current = null; s.set('coach', { ...c, answers: { ...c.answers, [`wrong:${line.type}`]: { value: line.text, day: today } } }); setSheet(null); s.say('Taken back. Check “What it knows” if a fact is off.', () => s.set('coach', c)); }}>That’s not right</button>}<button class="line" style={{ width: '100%' }} onClick={() => { const c = store.data.coach; spoken.current = null; s.set('coach', { ...c, muted: [...c.muted, line.type] }); setSheet(null); s.say('You won’t hear that kind again', () => s.set('coach', c)); }}>Don’t tell me this kind of thing</button><a class="link" href="#/ask">Ask something else</a></div>} />}
    {sheet === 'easier' && t && <Easier close={() => { setSheet(null); if (location.hash === '#/easier') go('#/today'); }} start={start} rest={rest} tired={d.sessions.filter((x) => diffDays(today, x.day) < 4).length >= 3} first={lower(exOf(s.lib, t.slots[0].exerciseId).name)} />}
    {sheet === 'time' && <Sheet title="Time and place" onClose={() => setSheet(null)}><p style={{ marginBottom: '8px' }}>I have</p><Pick label="Minutes" value={opts.minutes ?? d.profile.minutes} options={[10, 20, 30, 45, 60, 75, 90].map((m) => [m, `${m} min`])} onPick={(m) => setOpts({ ...opts, minutes: m })} /><p class="gap-s" style={{ marginBottom: '8px' }}>I’m at</p><Pick label="Place" value={place?.id} options={d.profile.places.map((p) => [p.id, p.name])} onPick={(id) => setOpts({ ...opts, placeId: id })} /><div class="gap-s"><button class="go" onClick={() => setSheet(null)}>Use this today</button></div></Sheet>}
    {sheet === 'feel' && <Feel now={feel} set={setFeel} close={() => setSheet(null)} />}<Toast /></Page>;
}
/** Applies an answer and says what it changed. */
export function reply(id: string, v: string) { const s = store, before = s.data, r = applyAnswer(s.data, s.lib, s.today(), id, v); if (r.patch.profile) s.set('profile', r.patch.profile); if (r.patch.plan) s.set('plan', r.patch.plan); if (r.patch.coach) s.set('coach', r.patch.coach); if (r.go) go(r.go); else s.say(r.say, () => { s.set('profile', before.profile); s.set('plan', before.plan); s.set('coach', before.coach); }); }
const addOne = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
function Easier({ close, start, first, rest, tired }: { close: () => void; start: (o: BuildOpts) => void; first: string; rest: () => void; tired: boolean }) {
  const p = store.data.profile, room = p.places.find((x) => x.quiet) ?? p.places.find((x) => x.id === 'nothing');
  return <Sheet title="Smaller is still training" onClose={close}><ul class="rows">
    <Row title={`Only ${first}`} sub="One exercise. You may stop after it and it counts." onClick={() => start({ only: 'first' })} />
    <li><div class="row"><span>I have</span><span class="chips mins">{[10, 20, 30].map((m) => <button onClick={() => start({ minutes: m })}>{m} min</button>)}</span></div></li>
    {room && p.placeId !== room.id && <Row title="Don’t leave the room" sub="The same muscles, with what is here" onClick={() => start({ placeId: room.id, minutes: 25 })} />}
    <Row title="Something different" sub="Another whole session, put together now" href="#/explore/quick/full" />
    <Row title="Just a stretch" sub="Eight quiet minutes" href="#/explore/quick/mobility" />
    <Row title="Rest today" sub={tired ? 'Three sessions in four days, so rest is the better choice' : 'The session moves to your next free day'} onClick={() => { close(); rest(); }} />
    <Row title="Set a time instead" sub="Pick the hour and the first thing you do" href="#/book" />
  </ul></Sheet>;
}
function Feel({ now, set, close }: { now: CheckIn | null; set: (f: CheckIn['feel'], more?: Partial<CheckIn>) => void; close: () => void }) {
  const say = (t: string) => { close(); store.say(t); };
  return <Sheet title="How are you today?" onClose={close}><Pick label="Feeling" value={now?.feel} options={[['good', 'Good'], ['okay', 'Okay'], ['rough', 'Rough']]} onPick={(f) => { set(f); say(f === 'rough' ? 'Lighter today: no increases, fewer small sets' : 'Noted'); }} />
    <ul class="rows gap-s"><Row title="Coming down with something" sub="Sniffles, no fever" onClick={() => { set('rough', { ill: 'mild' }); say('Easy version today. Stop if you feel worse.'); }} /><Row title="I have a fever" onClick={() => { set('rough', { ill: 'fever' }); close(); }} /><Row title="Something hurts" href="#/me/injury" /><Row title="Chest pain, fainting or odd breathlessness" onClick={() => { set('rough', { warning: true }); close(); }} /><Row title="I’ll be away, busy or ill for a while" href="#/plan/life" /></ul></Sheet>;
}
/** Two questions that decide whether an injury is moving the right way. */
export function InjuryCard({ id }: { id: string }) {
  const s = store, i = s.data.injuries.find((x) => x.id === id)!, today = s.today(), [worse, setWorse] = useState(false), last = i.checks.at(-1); if (last?.day === today) return null;
  const save = (pain: number) => { const back = worse && /ankle|foot|calf|shin|knee/.test(i.region) && way(s.data, today).at > 0 && jumpedYesterday(s.data, s.lib, today); s.put('injuries', { ...i, checks: [...i.checks, { day: today, at: s.stamp(), pain, worseNextMorning: worse }] }); if (back) s.set('coach', setback(s.data, today)); s.say(back ? 'One step back on the way to jumping. That is the right call.' :pain >= 6 ? 'That is a lot. Rest it, and have it seen.' : worse ? 'Doing less for it today' : 'Noted'); };
  return <section class="panel gap"><h2>How is your {i.region.replace(/_/g, ' ')}?</h2><p class="mut sm">0 is nothing, 10 is the worst you can imagine</p><div class="chips six gap-s">{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <button onClick={() => save(n)}>{n}</button>)}</div><label class="check gap-s"><input class="box" type="checkbox" checked={worse} onChange={(e) => setWorse(e.currentTarget.checked)} />Worse this morning than yesterday</label><button class="link" onClick={() => { s.put('injuries', { ...i, status: 'resolved', resolvedOn: today }); s.say('Good. It is planned for again, starting light.', () => s.put('injuries', i)); }}>It’s fine now</button></section>;
}
