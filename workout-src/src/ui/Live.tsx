import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Active, Exercise, ExerciseLog, PainLevel, SetLog, SwapReason } from '../domain/types';
import { barFor, grid, isTimed, loadBar, showAmount, showLoad, showNum, showSec, takesLoad, usesLoad } from '../domain/units';
import { diffDays, shortDay } from '../domain/util';
import { said } from '../coach/choose';
import { reaction, type Say } from '../coach/moments';
import { list, lower, word } from '../coach/words';
import { available, exOf, exposures, REGION, regionOf, usable } from '../engine/lib';
import * as L from '../engine/live';
import { oddEntry } from '../engine/quality';
import { pace, swapOptions } from '../engine/session';
import { beep, useAwake, wakeAudio } from './device';
import { go as nav, store, useClock, useStore } from './store';
import { Go, kgSheet, NumberSheet, Pick, Row, Sheet, Toast, Txt, Why } from './parts';
import { HowTo } from './Exercise';

type Open = null | 'kg' | 'reps' | 'sec' | 'swap' | 'hurt' | 'more' | 'all' | 'how' | 'odd' | 'leave' | 'add' | 'note' | 'why' | 'say' | 'call' | { fix: string };
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** What to do to one side of the bar, starting from what the earlier sets left on it. */
function plates(ex: Exercise, kg: number | undefined, before: SetLog[]): string | null {
  const st = store.data.settings, u = st.units; if (kg == null || !['barbell', 'plate_loaded'].includes(ex.loading)) return null;
  const bar = ex.loading === 'barbell' ? barFor(ex, st) : 0, n = (p: number[]) => list([...p].sort((a, b) => b - a).map((x) => showNum(x, u))); let on: number[] = [], started = false;
  for (const x of before) if (x.done && x.kg != null) { const r = loadBar(on, bar, x.kg, st.plates); if (r) { on = r.now; started = true; } }
  const r = loadBar(on, bar, kg, st.plates); if (!r) return null; if (!started) return r.on.length ? `Each side: ${n(r.on)}` : ex.loading === 'barbell' ? 'Empty bar' : null;
  return !r.off.length && !r.on.length ? 'Leave the bar as it is' : `Each side: ${[r.off.length ? `take off ${n(r.off)}` : '', r.on.length ? `add ${n(r.on)}` : ''].filter(Boolean).join(', ')}`;
}
export function Live() {
  const s = useStore(), a = s.data.active, [open, setOpen] = useState<Open>(null), [say, setSay] = useState<Say | null>(null), rung = useRef(0);
  const resting = a?.phase === 'rest' && a.at >= 0, holding = a?.holdFrom != null, now = useClock(resting || holding ? 250 : 15000, !!a); useAwake(!!a && s.data.settings.awake);
  const c = a ? L.current(a) : null, ex = c ? exOf(s.lib, c.log.exerciseId) : null, left = resting ? (a.restUntil! - now) / 1000 : 0, holdLeft = holding && c ? (c.set.target.sec ?? 30) - (now - a!.holdFrom!) / 1000 : 0;
  useEffect(() => { if (!a) nav('#/today'); }, [!a]);
  useEffect(() => { if (resting && left <= 0 && left > -5 && rung.current !== a!.restUntil) { rung.current = a!.restUntil!; if (s.data.settings.sound) beep(); } }, [left <= 0]);
  const best = useMemo(() => (ex ? Math.max(0, ...usable(exposures(s.data.sessions, ex.id)).flatMap((x) => x.sets.map((q) => q.kg ?? 0))) || null : null), [ex?.id]);
  useEffect(() => { if (holding && holdLeft <= 0) { if (s.data.settings.sound) beep(); finish({ sec: c!.set.target.sec }); } }, [holding && holdLeft <= 0]);
  if (!a) return null; const st = s.data.settings, u = st.units;

  function finish(o: { sec?: number; odd?: boolean; reps?: number } = {}) {
    wakeAudio(); const act = store.data.active!, cur = L.current(act); if (!cur) return; const e = exOf(s.lib, cur.log.exerciseId);
    if (o.reps != null) store.live((x, n) => L.setDraft(x, { reps: o.reps }, n));
    const d = { ...cur.set.target, ...store.data.active!.draft }; if (!o.odd && oddEntry({ kg: d.kg, reps: d.reps, sec: d.sec }, e, best)) { setOpen('odd'); return; }
    store.live((x, n) => L.finishSet(x, s.lib, st, n, { sec: o.sec, odd: o.odd, best })); setOpen(null);
    const r = reaction(store.data, s.lib, store.data.active!.session, cur.set.id, store.today()); setSay(r); if (r) store.set('coach', said(store.data.coach, r, store.today(), 'set'));
  }
  const undo = () => { store.live(L.undo); setSay(null); }, mins = Math.max(0, Math.floor((now - a.startedMs) / 60000)), rest = L.minutesLeft(a, s.lib, pace(s.data.sessions));
  const doneSets = a.session.exercises.flatMap((e) => e.sets).filter((x) => x.done), lastBar = [...a.session.exercises].reverse().flatMap((e) => [...e.sets].reverse().map((x) => ({ e, x }))).filter(({ x }) => x.done && x.doneAt).sort((p, q) => (p.x.doneAt! < q.x.doneAt! ? 1 : -1))[0];
  const side = ex && c ? plates(ex, a.draft?.kg ?? c.set.target.kg, c.log.sets) : null;
  const top = <><div class="between top"><button onClick={() => nav('#/today')}>Hide</button><button onClick={() => setOpen('all')}><span><span class="b">{mins} min</span><span class="mut">{a.at >= 0 ? `, done by ${time(a.hardStop ?? now + rest * 60000)}` : ''}</span></span></button></div>
    <button onClick={() => setOpen('all')} aria-label="Show the whole session" style={{ display: 'block', width: '100%' }}><span class="rail">{a.session.exercises.map((e, i) => <i class={e.skipped || e.sets.every((x) => x.done) ? 'd' : i === a.at ? 'n' : ''} style={{ flex: Math.max(1, e.sets.length) }} />)}</span></button></>;

  if (a.phase === 'warmup') return <div class="app"><main>{top}<h1>Warm up</h1><p class="mut gap-s">About four minutes. Easy cardio or a brisk walk first, then these.</p><ul class="rows gap-s">{(a.warmupDrills ?? []).map((id) => <Row title={exOf(s.lib, id).name} right={<span class="mut">30 s</span>} href={`#/ex/${id}`} />)}</ul>{a.notes?.map((n) => <p class="gap-s sm">{n}</p>)}{a.dropped?.length ? <p class="gap-s sm mut">Left out to fit the time: {list(a.dropped.map(lower))}.</p> : null}</main>
    <div class="deck"><p class="mut" style={{ marginBottom: '14px' }}>First: {lower(exOf(s.lib, a.session.exercises[0].exerciseId).name)}</p><Go big onClick={() => { wakeAudio(); store.live(L.endWarmup); }}>Warm, first set</Go></div>{sheets()}</div>;

  if (!c || !ex) return <Finish a={a} top={top} undo={undo} rateSet={rateRow()} />;
  const d = a.draft ?? {}, t = c.set.target, kg = d.kg ?? t.kg, reps = d.reps ?? t.reps, timed = isTimed(ex) || t.minutes != null, isOpen = !!t.open, hist = usable(exposures(s.data.sessions, ex.id)).slice(-3), mine = c.log.sets.filter((x) => x.done && x.kind === 'work');
  const setNote = s.data.profile.setupNotes[`${ex.id}@${a.session.placeId ?? ''}`], oldNote = [...exposures(s.data.sessions, ex.id)].reverse().find((x) => x.log.note && diffDays(store.today(), x.day) < 90), ends = (x: SetLog[]) => { const l = x.at(-1), r = l?.rir; return r == null || l?.rirSource === 'v1-maybe-default' ? '' : `${r >= 4 ? '4+' : r} left`; };
  const amounts = (x: SetLog[]) => { const same = x.every((q) => Math.abs((q.kg ?? 0) - (x[0].kg ?? 0)) < 1e-6); return same && x[0].reps != null && x[0].kg ? `${showNum(x[0].kg, u)} x ${x.map((q) => q.reps ?? 0).join(', ')}` : x.map((q) => showAmount(q, ex, u)).join(', '); };

  function rateRow() { const id = a!.rate, log = a!.session.exercises.find((e) => e.sets.some((x) => x.id === id)), set = log?.sets.find((x) => x.id === id); if (!log || !set || log.pain) return null; const other = log !== c?.log ? `${exOf(s.lib, log.exerciseId).name}: how` : 'How';
    return <div class="gap-s"><p id="rate" style={{ marginBottom: '8px' }}>{other} many more could you do?</p><div class="chips" role="group" aria-labelledby="rate">{[0, 1, 2, 3, 4].map((r) => <button aria-pressed={set.rir === r} onClick={() => store.live((x, n) => L.rate(x, s.lib, st, r, n))}>{r === 4 ? '4+' : r}</button>)}</div>
      {a!.offer && <div class="offer"><span>{a!.offer.dir === 'up' ? 'That looked light.' : 'That was a fight.'} {showLoad(a!.offer.kg, u, exOf(s.lib, log.exerciseId))} for the rest?</span><button class="plain b" onClick={() => store.live(L.takeOffer)}>Change it</button></div>}</div>; }
  const numbers = <div class="nums">{timed ? <button onClick={() => t.sec != null && setOpen('sec')} aria-label={`Time ${showSec(d.sec ?? t.sec ?? 0)}, change`}><span class="num">{t.minutes != null ? t.minutes : holding ? Math.max(0, Math.ceil(holdLeft)) : d.sec ?? t.sec}</span><span class="unit">{t.minutes != null ? 'minutes' : holding ? 'seconds to go' : 'seconds'}</span></button> : <>
      {(usesLoad(ex) || (kg ?? 0) > 0) && kg != null ? <><button onClick={() => setOpen('kg')} aria-label={`Weight ${showLoad(kg, u, ex)}, change`}><span class={`num${showNum(kg, u).length + String(reps ?? t.meters).length > 5 ? ' tight' : ''}`}>{showNum(kg, u)}</span><span class="unit">{ex.loading === 'dumbbell_pair' ? `${u} each hand` : ex.loading === 'assisted' ? `${u} of help` : u}</span></button><span class="x" aria-hidden="true">x</span></> : null}
      {t.meters != null ? <span><span class="num">{t.meters}</span><span class="unit">meters</span></span> : <button onClick={() => setOpen('reps')} aria-label={`${reps} reps${isOpen ? ' or more' : ''}, change`}><span class={`num${kg != null && showNum(kg, u).length + String(reps).length > 5 ? ' tight' : ''}`}>{reps}{isOpen && d.reps == null ? '+' : ''}</span><span class="unit">{ex.laterality === 'unilateral' ? 'reps each side' : 'reps'}</span></button>}</>}</div>;
  const label = c.set.kind === 'warmup' ? `Warm-up ${c.no} of ${c.of}` : `Set ${c.no} of ${c.of}${c.log.group ? ', superset' : ''}`, hint = isOpen ? (c.log.rx?.forecast ? `Last set: as many good reps as you have, ${t.repsMax} at most. I say ${c.log.rx.forecast.reps}.` : `Last set: keep going while it stays clean. Stop with about two left, or at ${t.repsMax}.`) : c.set.kind === 'work' && c.log.role === 'main' && hist.length && !c.log.pain ? `Beat: ${showAmount(hist.at(-1)!.sets[Math.min(c.no - 1, hist.at(-1)!.sets.length - 1)], ex, u)}` : null;

  return <div class="app"><main>{top}
    <button onClick={() => setOpen('how')} style={{ display: 'block', width: '100%', minHeight: '48px' }}><h1 style={{ fontSize: ex.name.length > 26 ? '1.8rem' : '2.2rem' }}>{ex.name}</h1></button>
    {say && resting ? <button class="say acc gap-s" style={{ marginBottom: '8px' }} onClick={() => setOpen('say')}>{say.text}</button> : c.log.rx && !mine.length ? <button class="mut sm" style={{ minHeight: '44px', textAlign: 'left' }} onClick={() => setOpen('why')}>{c.log.pain ? 'Lighter from here. Stop if it gets worse.' : c.log.rx.reason}</button> : null}
    <table class="ledger gap-s"><caption class="vh">Earlier sessions and today’s sets</caption><tbody>
      {hist.map((x) => <tr class="old"><td>{shortDay(x.day)}</td><td>{amounts(x.sets)}</td><td>{ends(x.sets)}</td></tr>)}
      {mine.map((x, i) => <tr><td>Set {i + 1}</td><td><button aria-label={`Set ${i + 1}, ${showAmount(x, ex, u)}, fix`} onClick={() => setOpen({ fix: x.id })}>{showAmount(x, ex, u)}</button></td><td>{x.quality === 'pain' ? 'hurt' : x.quality === 'suspicious' ? 'not counted' : x.rir != null ? `${x.rir >= 4 ? '4+' : x.rir} left` : ''}</td></tr>)}
    </tbody></table>
    {setNote && <p class="gap-s"><span class="mut">Setup: </span>{setNote}</p>}{oldNote && <p class="gap-s"><span class="mut">Your note, {shortDay(oldNote.day)}: </span>{oldNote.log.note}</p>}
  </main>
    <div class="deck">{resting ? <>
      <div class="between"><span class={`clock${left <= 0 ? ' over' : ''}`} role="timer" aria-label="Rest left">{left > 0 ? showSec(Math.ceil(left)) : 'Ready'}</span><button class="plain" onClick={() => store.live((x, n) => L.moreRest(x, n))}>+30 s</button></div><span class="vh" aria-live="assertive">{left <= 0 ? 'Rest is over' : left <= 10 ? 'Ten seconds left' : ''}</span>
      {rateRow()}
      <p class="gap-s"><span class="mut">Next: </span><span class="b">{lastBar?.e.exerciseId !== c.log.exerciseId ? `${lower(ex.name)}, ` : ''}{t.minutes != null ? `${t.minutes} min` : showAmount({ ...t, kg, reps } as SetLog, ex, u)}{isOpen ? '+' : ''}</span>{side && <span class="mut">. {side}</span>}</p>
      <div class="gap-s"><Go onClick={() => { wakeAudio(); store.live(L.goNow); setSay(null); }}>{left > 0 ? 'Go now' : 'Start the set'}</Go></div>
      <div class="acts"><button class="plain" onClick={undo}>Undo set</button><button class="plain" onClick={() => setOpen('hurt')}>Hurts</button><button class="plain" onClick={() => setOpen('more')}>More</button></div>
    </> : <>
      <div class="between"><span class="b">{label}</span>{doneSets.length > 0 && !holding && <button class="plain mut" onClick={undo}>Undo</button>}</div>
      {numbers}<p class="mut" style={{ minHeight: '1.5rem', marginBottom: '14px' }}>{[side, hint].filter(Boolean).join('. ')}{isOpen && c.log.rx?.forecast && (() => { const f = s.data.forecasts.find((x) => x.sessionId === a.session.id && x.exerciseId === ex.id && x.actual == null); return f && <>{' '}<button class="plain b call" onClick={() => setOpen('call')}>{f.call != null ? `You say ${f.call}` : 'Your call?'}</button></>; })()}</p>
      {timed && t.sec != null ? holding ? <Go big onClick={() => finish({ sec: Math.max(1, Math.round((store.now() - a.holdFrom!) / 1000)) })}>Stop here</Go> : <Go big onClick={() => { wakeAudio(); store.live(L.startHold); }}>Start the timer</Go> : <Go big onClick={() => (isOpen && d.reps == null ? setOpen('reps') : finish())}>Done</Go>}
      <div class="acts"><button class="plain" onClick={() => setOpen('swap')}>Swap</button><button class="plain" onClick={() => setOpen('hurt')}>Hurts</button><button class="plain" onClick={() => setOpen('more')}>More</button></div>
    </>}</div>{sheets()}</div>;

  // Called, not mounted: as a component it would lose typed numbers on every clock tick.
  function sheets() {
    const close = () => setOpen(null); if (!open) return <Toast high />;
    if (open === 'all') return <Overview a={a!} close={close} leave={() => setOpen('leave')} />;
    if (open === 'leave') return <Sheet title="When do you have to leave?" onClose={close}><p class="mut" style={{ marginBottom: '14px' }}>What is left gets trimmed to fit. Main lifts go last.</p><Pick label="Leave in" options={[[10, '10 min'], [15, '15 min'], [20, '20 min'], [30, '30 min'], [45, '45 min']]} onPick={(m) => { const r = L.fitTo(store.data.active!, s.lib, store.now() + m * 60000, store.now(), pace(s.data.sessions)); store.set('active', r.active); close(); store.say(r.dropped.length ? `Left out: ${list(r.dropped.map(lower))}` : 'That already fits', () => store.live(L.undo)); }} /></Sheet>;
    if (!c || !ex) return null; const i = c.index;
    if (open === 'how') return <Sheet title={ex.name} onClose={close}><HowTo ex={ex} /></Sheet>;
    if (open === 'why') return <Why text={c.log.rx!.reason} why={[...hist.map((x) => `${shortDay(x.day)}: ${amounts(x.sets)}${ends(x.sets) ? `, ${ends(x.sets)}` : ''}`), ...(c.log.rx!.limits.length ? [`Held back by: ${c.log.rx!.limits.join(', ')}`] : ['Nothing held it back'])]} onClose={close} />;
    if (open === 'say' && say) return <Why text={say.text} why={say.why} onClose={close} />;
    if (open === 'odd') return <Sheet title="Is that right?" onClose={close}><p class="say">{showAmount({ ...t, kg, reps } as SetLog, ex, u)} is far from anything you have logged on {lower(ex.name)}.</p><div class="stack"><button class="go" onClick={() => setOpen(usesLoad(ex) ? 'kg' : 'reps')}>Fix it</button><button class="line" style={{ width: '100%' }} onClick={() => finish({ odd: true })}>Keep it, but leave it out of records</button></div></Sheet>;
    if (open === 'kg') { const k = kgSheet(kg ?? 0, grid(ex, st).step, u); return <NumberSheet title="Weight" value={k.value} step={k.step} unit={u} onClose={close} onSave={(v) => { store.live((x, n) => L.setDraft(x, { kg: k.toKg(v) }, n)); close(); }} />; }
    if (open === 'call') { const f = store.data.forecasts.find((x) => x.sessionId === a!.session.id && x.exerciseId === ex.id && x.actual == null); const from = Math.max(1, (f?.reps ?? 8) - 5); return f ? <NumberSheet title="Your call for this set" value={f.call ?? f.reps} step={1} quick={Array.from({ length: 15 }, (_, j) => from + j)} onClose={close} onSave={(v) => { store.put('forecasts', { ...f, call: Math.round(v) }); close(); }} /> : null; }
    if (open === 'reps') { const base = reps ?? 8, from = Math.max(1, Math.min(base - 4, 11)), q = Array.from({ length: 15 }, (_, j) => from + j); return <NumberSheet title={isOpen ? 'How many did you get?' : 'Reps'} value={base} step={1} quick={q} onClose={close} onSave={(v) => { if (isOpen) finish({ reps: Math.round(v) }); else { store.live((x, n) => L.setDraft(x, { reps: Math.round(v) }, n)); close(); } }} />; }
    if (open === 'sec') return <NumberSheet title="Seconds" value={d.sec ?? t.sec ?? 30} step={5} quick={[10, 15, 20, 25, 30, 40, 45, 60, 75, 90]} onClose={close} onSave={(v) => { store.live((x, n) => { const y = L.setDraft(x, { sec: v }, n); const cu = L.current(y); if (cu) cu.set.target.sec = v; return y; }); close(); }} />;
    if (open === 'swap') return <SwapSheet log={c.log} index={i} close={close} />;
    if (open === 'hurt') return <HurtSheet ex={ex} index={i} close={close} swap={() => setOpen('swap')} />;
    if (open === 'add') return <AddSheet close={close} />;
    if (open === 'note') return <NoteSheet log={c.log} index={i} ex={ex} close={close} />;
    if (typeof open === 'object') { const set = a!.session.exercises.flatMap((e) => e.sets).find((x) => x.id === open.fix); return set ? <FixSheet set={set} ex={ex} close={close} /> : null; }
    const act = (label: string, f: (x: Active, n: number) => Active, after?: string) => <Row title={label} onClick={() => { store.live(f); close(); if (after) store.say(after, () => store.live(L.undo)); }} />;
    return <Sheet title={ex.name} onClose={close}><ul class="rows">{act('Add a set', (x, n) => L.addSet(x, i, n), 'One more set')}{act('Drop a set', (x, n) => L.dropSet(x, i, n), 'One set fewer')}{c.set.kind === 'warmup' && act('Skip the warm-up sets', L.skipWarmups)}{act('Do this later', (x, n) => L.later(x, i, n), 'Moved to the end')}{act('Skip this exercise', (x, n) => L.skipExercise(x, i, n), `${ex.name} skipped`)}
      <Row title="Swap it" onClick={() => setOpen('swap')} /><Row title="Add an exercise" onClick={() => setOpen('add')} /><Row title="Write a note or setup" onClick={() => setOpen('note')} /><Row title="I have to leave soon" onClick={() => setOpen('leave')} />{takesLoad(ex) && !usesLoad(ex) && <Row title="Add weight" onClick={() => setOpen('kg')} />}
      <Row title="Finish now" sub="What you did counts" onClick={() => { store.live((x, n) => { const y: Active = JSON.parse(JSON.stringify(x)); y.undo = x.undo; for (const e of y.session.exercises) if (e.sets.every((q) => !q.done)) e.skipped = true; else e.sets = e.sets.filter((q) => q.done); y.at = -1; y.phase = 'rest'; y.updatedAt = n; return y; }); close(); }} />
      <Row title="Throw this session away" onClick={() => { const keep = store.data.active!; store.set('active', null); nav('#/today'); store.say('Session thrown away', () => { store.set('active', keep); nav('#/live'); }); }} /></ul></Sheet>;
  }
}
function Overview({ a, close, leave }: { a: Active; close: () => void; leave: () => void }) {
  const u = store.data.settings.units; return <Sheet title={a.session.name} onClose={close}><ul class="rows">{a.session.exercises.map((e, i) => { const ex = exOf(store.lib, e.exerciseId), w = e.sets.filter((x) => x.kind === 'work'), n = w.filter((x) => x.done).length; return <Row title={<span class={i === a.at ? 'b' : ''}>{ex.name}</span>} sub={e.skipped ? 'Skipped' : n ? `${n} of ${w.length} done` : `${w.length} sets`} right={w[0] && showAmount((w.filter((x) => x.done).at(-1) ?? { ...w[0].target, rir: null }) as SetLog, ex, u)} onClick={() => { store.live((x, t) => L.jump(x, i, t)); close(); }} />; })}</ul><div class="acts gap-s"><button class="plain" onClick={leave}>I have to leave soon</button></div></Sheet>;
}
function SwapSheet({ log, index, close }: { log: ExerciseLog; index: number; close: () => void }) {
  const [why, setWhy] = useState<SwapReason | null>(null), s = store, name = lower(exOf(s.lib, log.exerciseId).name), opts = useMemo(() => (why ? swapOptions(s.data, s.lib, log, why, s.data.active!.session, s.today(), log.pain?.region) : []), [why]);
  const reasons: [SwapReason, string, string][] = [['taken', 'Machine taken', 'Same muscles, other equipment'], ['missing', 'Don’t have it here', 'I will remember that for this place'], ['hurts', 'It hurts', 'Easier on the joint'], ['dislike', 'Don’t like it', 'Different feel, and planned less often'], ['other', 'Just something else', 'No reason needed']];
  return <Sheet title={why ? 'Do this instead' : `Swap ${name}`} onClose={close}><ul class="rows">{!why ? reasons.map(([r, t, sub]) => <Row title={t} sub={sub} onClick={() => setWhy(r)} />) : opts.map(({ ex, why: w }) => { const l = s.logFor(ex.id, log, s.data.active!.session), first = l.sets.find((x) => x.kind === 'work'); return <Row title={ex.name} sub={w} right={first && showAmount(first.target, ex, s.data.settings.units)} onClick={() => {
    s.live((x, n) => L.swap(x, index, l, why, n)); s.event('swap', log.exerciseId, { reason: why, to: ex.id });
    if (why === 'dislike') { const p = s.data.profile, k = s.data.events.filter((e) => e.type === 'swap' && e.ref === log.exerciseId && e.data?.reason === 'dislike').length; if (k >= 2 && !p.bans.includes(log.exerciseId)) s.set('profile', { ...p, bans: [...p.bans, log.exerciseId] }); }
    if (why === 'missing') { const from = exOf(s.lib, log.exerciseId), p = s.data.profile, id = s.data.active!.session.placeId ?? p.placeId, gone = from.equipment.filter((q) => !['bench', 'wall', 'mat', 'open_space', 'rack', 'dumbbell'].includes(q)).slice(0, 1); if (gone.length) s.set('profile', { ...p, places: p.places.map((q) => (q.id === id ? { ...q, equipment: q.equipment.filter((z) => !gone.includes(z)) } : q)) }); }
    close(); s.say(`${ex.name} instead`, () => s.live(L.undo));
  }} />; })}</ul>{why && !opts.length && <p class="gap-s">Nothing here matches. Skip it and the week will make up for it.</p>}</Sheet>;
}
function HurtSheet({ ex, index, close, swap }: { ex: Exercise; index: number; close: () => void; swap: () => void }) {
  const [level, setLevel] = useState<PainLevel | null>(null), [region, setRegion] = useState<string | undefined>(), like = Object.entries(REGION).sort(([, a], [, b]) => score(b) - score(a)); function score(r: (typeof REGION)[string]) { return (r.patterns.includes(ex.pattern) ? 2 : 0) + (r.muscles.some((m) => ex.primary.includes(m)) ? 1 : 0) + (r.stresses.some((x) => ex.stresses.includes(x)) ? 1 : 0); }
  if (level) return <Sheet title={level === 3 ? 'That exercise is done for today' : 'Backing off'} onClose={close}><p class="say">{level === 3 ? 'Sharp pain ends it. If it is severe, swelling, or you can’t put weight on it, get it checked today.' : 'The weight is down and won’t go up again until one pain-free session.'}</p>{region && recent(region) >= 3 && <p class="say">This is the {word(recent(region))}th time your {regionOf(region).replace('_', ' ')} has come up lately. Have it looked at.</p>}<div class="stack"><button class="go" onClick={close}>{level === 3 ? 'Next exercise' : 'Carry on lighter'}</button>{level !== 3 && <button class="line" style={{ width: '100%' }} onClick={swap}>Swap it instead</button>}</div><p class="mut sm gap-s">General guidance, not a diagnosis.</p></Sheet>;
  const pick = (l: PainLevel) => { store.live((x, n) => L.hurt(x, index, l, region, store.lib, store.data.settings, n)); store.event('pain', ex.id, { level: l, region }); setLevel(l); };
  return <Sheet title="What does it feel like?" onClose={close}><p style={{ marginBottom: '8px' }}>Where? <span class="mut">(optional)</span></p><Pick label="Where it hurts" value={region} options={like.slice(0, 6).map(([k, r]) => [k, r.name.charAt(0).toUpperCase() + r.name.slice(1)])} onPick={setRegion} /><ul class="rows gap-s"><Row title="Uncomfortable" sub="Noticeable, not getting worse" onClick={() => pick(1)} /><Row title="Painful" sub="Changes how I move" onClick={() => pick(2)} /><Row title="Sharp or sudden" sub="A stab, a pop, or it stopped me" onClick={() => pick(3)} /></ul></Sheet>;
}
const recent = (r: string) => new Set(store.data.sessions.slice(-14).filter((s) => s.exercises.some((e) => e.pain?.region && regionOf(e.pain.region) === r)).map((s) => s.day)).size + 1;
function NoteSheet({ log, index, ex, close }: { log: ExerciseLog; index: number; ex: Exercise; close: () => void }) {
  const p = store.data.profile, key = `${ex.id}@${store.data.active!.session.placeId ?? ''}`, [note, setNote] = useState(log.note ?? ''), [setup, setSetup] = useState(p.setupNotes[key] ?? '');
  return <Sheet title={ex.name} onClose={close}><div class="stack"><Txt label="Note. It comes back next time you do this." area value={note} onInput={setNote} /><Txt label="Setup here: seat, pin, grip, bench angle" value={setup} onInput={setSetup} /><button class="go" onClick={() => { store.live((x, n) => L.note(x, index, note.trim(), n)); const all = { ...p.setupNotes }; if (setup.trim()) all[key] = setup.trim(); else delete all[key]; store.set('profile', { ...p, setupNotes: all }); close(); }}>Save</button></div></Sheet>;
}
function FixSheet({ set, ex, close }: { set: SetLog; ex: Exercise; close: () => void }) {
  const u = store.data.settings.units, [part, setPart] = useState<'kg' | 'reps' | null>(null), k = kgSheet(set.kg ?? 0, grid(ex, store.data.settings).step, u), save = (p: Parameters<typeof L.correct>[2]) => store.live((x, n) => L.correct(x, set.id, p, n));
  if (part === 'kg') return <NumberSheet title="Weight" value={k.value} step={k.step} unit={u} onClose={() => setPart(null)} onSave={(v) => { save({ kg: k.toKg(v) }); setPart(null); }} />;
  if (part === 'reps') return <NumberSheet title="Reps" value={set.reps ?? 0} step={1} quick={Array.from({ length: 20 }, (_, i) => i + 1)} onClose={() => setPart(null)} onSave={(v) => { save({ reps: Math.round(v) }); setPart(null); }} />;
  return <Sheet title="Fix this set" onClose={close}><ul class="rows">{set.kg != null && <Row title="Weight" right={showLoad(set.kg, u, ex)} onClick={() => setPart('kg')} />}{set.reps != null && <Row title="Reps" right={set.reps} onClick={() => setPart('reps')} />}</ul><p class="gap-s" style={{ marginBottom: '8px' }}>How many more could you do?</p><div class="chips">{[0, 1, 2, 3, 4].map((r) => <button aria-pressed={set.rir === r} onClick={() => save({ rir: r })}>{r === 4 ? '4+' : r}</button>)}</div></Sheet>;
}
function AddSheet({ close }: { close: () => void }) {
  const [q, setQ] = useState(''), s = store, place = s.data.profile.places.find((p) => p.id === (s.data.active!.session.placeId ?? s.data.profile.placeId)) ?? s.data.profile.places[0], hits = [...s.lib.values()].filter((e) => available(e, place) && !['cardio', 'warmup', 'breathing'].includes(e.modality) && `${e.name} ${e.aliases.join(' ')}`.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
  return <Sheet title="Add an exercise" onClose={close}><Txt label="Search" value={q} onInput={setQ} /><ul class="rows gap-s">{hits.map((e) => <Row title={e.name} onClick={() => { s.live((x, n) => L.addExercise(x, s.logFor(e.id, undefined, x.session), n)); close(); s.say(`${e.name} is next`, () => s.live(L.undo)); }} />)}</ul></Sheet>;
}
function Finish({ a, top, undo, rateSet }: { a: Active; top: preact.ComponentChildren; undo: () => void; rateSet: preact.ComponentChildren }) {
  const [effort, setEffort] = useState<number | undefined>(), [note, setNote] = useState(''), u = store.data.settings.units, first = a.session.format === 'first', n = a.session.exercises.flatMap((e) => e.sets).filter((x) => x.done && x.kind === 'work').length;
  const end = () => { const s = store.finish({ effort, note: note.trim() || undefined }); nav(`#/summary/${s.id}`); };
  return <div class="app"><main>{top}<h1>{first ? 'That was the deal' : n ? 'That is everything' : 'Nothing logged yet'}</h1>{first && <p class="gap-s">Stop here and it counts. Or keep going. Both are fine.</p>}<ul class="rows gap-s">{a.session.exercises.filter((e) => e.sets.some((x) => x.done)).map((e) => { const ex = exOf(store.lib, e.exerciseId), w = e.sets.filter((x) => x.done && x.kind === 'work'); return <Row title={ex.name} right={w.map((x) => showAmount(x, ex, u)).slice(-1)[0]} sub={`${w.length} sets`} />; })}</ul><div class="gap-s"><Txt label="Anything to remember?" value={note} onInput={setNote} /></div></main>
    <div class="deck">{rateSet}<p class="gap-s" id="eff" style={{ marginBottom: '8px' }}>How hard was the whole session? <span class="mut">(optional)</span></p><div class="chips ten" role="group" aria-labelledby="eff">{[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => <button aria-pressed={effort === x} onClick={() => setEffort(x)}>{x}</button>)}</div>
      <div class="gap-s"><Go onClick={end}>{first ? 'Stop here' : 'Finish'}</Go></div><div class="acts"><button class="plain" onClick={undo}>Undo</button>{first && a.dropped?.length ? <button class="plain b" onClick={() => { const x = store.data.active!, p = store.data.plan?.templates.find((t) => t.id === x.session.templateId); if (!p) return; store.live((y, t) => { let z = y; for (const slot of p.slots.filter((q) => !y.session.exercises.some((e) => e.exerciseId === q.exerciseId))) { const l = store.logFor(slot.exerciseId, { ...y.session.exercises[0], role: slot.role, repRange: slot.repRange, restSec: slot.restSec, sets: Array.from({ length: slot.sets }, (_, i) => ({ ...y.session.exercises[0].sets.at(-1)!, id: `${i}`, kind: 'work' as const })) }, y.session); z = { ...z, session: { ...z.session, exercises: [...z.session.exercises, l] } }; } const { format: _f, ...rest } = z.session; return L.jump({ ...z, session: rest, updatedAt: t }, y.session.exercises.length, t); }); }}>Keep going</button> : null}</div></div><Toast high /></div>;
}
