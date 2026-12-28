import { describe, expect, it } from 'vitest';
import { isTimed } from '../../src/domain/units';
import { applyAnswer, forget, replaceEx } from '../../src/coach/answer';
import { available, exOf, hurtBy } from '../../src/engine/lib';
import { buildMix, FOCUS, FORMATS, type Format } from '../../src/engine/mix';
import { makePlan } from '../../src/engine/planner';
import { trends, verdict, keptWeeks } from '../../src/engine/trends';
import type { Plan } from '../../src/domain/types';
import { lib, mkLog, mkSession, T, world } from './helpers';

const now = `${T}T16:00:00.000Z`;
describe('one-off sessions', () => {
  const d = world([]);
  it('builds something that fits every time, place and focus', () => {
    for (const place of d.profile.places) for (const focus of [...Object.keys(FOCUS), 'hamstrings', 'chest']) for (const minutes of [10, 20, 45]) for (const seed of [1, 2, 3]) {
      const b = buildMix(d, lib, T, now, { focus, minutes, placeId: place.id, seed }), id = `${place.id} ${focus} ${minutes} ${seed}`;
      if (!b.session.exercises.length) { expect(b.notes.length, id).toBeGreaterThan(0); continue; }
      expect(b.minutes, id).toBeLessThanOrEqual(minutes * 1.4 + 4); expect(new Set(b.session.exercises.map((e) => e.exerciseId)).size, id).toBe(b.session.exercises.length);
      for (const e of b.session.exercises) { const ex = exOf(lib, e.exerciseId); expect(available(ex, place), `${id} ${ex.id}`).toBe(true); expect(e.sets.length, id).toBeGreaterThan(0); for (const s of e.sets) expect(s.target.reps ?? s.target.sec ?? s.target.minutes ?? s.target.meters, `${id} ${ex.id}`).toBeGreaterThan(0); if (place.quiet) expect(ex.stresses).not.toContain('impact'); }
    }
  });
  it('gives the same session for the same seed and another one for the next', () => { const f = (seed: number) => buildMix(d, lib, T, now, { focus: 'full', minutes: 30, placeId: 'gym', seed }).session.exercises.map((e) => e.exerciseId).join(); expect(f(4)).toBe(f(4)); expect(new Set([1, 2, 3, 4, 5, 6].map(f)).size).toBeGreaterThan(3); });
  it('stays away from an active injury', () => { const h = world([], { injuries: [{ id: 'i', region: 'ankle', side: 'left', startedOn: T, status: 'active', checks: [] }] }); for (let seed = 0; seed < 12; seed++) for (const e of buildMix(h, lib, T, now, { focus: 'legs', minutes: 40, placeId: 'gym', seed }).session.exercises) expect(hurtBy(exOf(lib, e.exerciseId), 'ankle')).toBe(false); });
  it('can be asked for every format', () => { for (const format of Object.keys(FORMATS) as Format[]) { const focus = format === 'flow' ? 'mobility' : ['steady', 'intervals'].includes(format) ? 'cardio' : 'push', b = buildMix(d, lib, T, now, { focus, minutes: 20, placeId: 'gym', seed: 3, format }); expect(b.session.exercises.length, format).toBeGreaterThan(0); if (format === 'minute') expect(b.session.exercises[0].every).toBe(60); if (format === 'flow') expect(b.session.exercises.every((e) => isTimed(exOf(lib, e.exerciseId)))).toBe(true); } });
});
describe('answers change something', () => {
  const d = world([]); d.plan = makePlan({ profile: d.profile, lib, settings: d.settings, injuries: [], sessions: [], today: T, id: 'p' }); const id = d.plan.templates[0].slots[2].exerciseId, uses = (p?: Plan | null) => p!.templates.flatMap((t) => t.slots.map((s) => s.exerciseId));
  it('takes a disliked exercise out and never plans it again', () => { const r = applyAnswer(d, lib, T, `swap:${id}`, 'dislike'); expect(uses(r.patch.plan)).not.toContain(id); expect(r.patch.profile!.bans).toContain(id); expect(uses(r.patch.plan!)).toHaveLength(uses(d.plan).length); });
  it('forgetting undoes it', () => { const r = forget({ ...d, profile: { ...d.profile, bans: [id] } }, `ban:${id}`); expect(r.profile!.bans).toEqual([]); });
  it('replacing keeps the shape of the day', () => { const r = replaceEx(d, lib, T, id); expect(uses(r)).not.toContain(id); });
});
describe('trends', () => {
  const up = [0, 1, 2, 3, 4, 5].map((i) => mkSession(50 - i * 9, [mkLog('back-squat', [{ lb: 185 + i * 10, reps: 5, rir: 2 }])]));
  it('says what moves and does not call a trend early', () => { expect(verdict(world(up), lib, T).title).toBe('Squat is moving'); expect(trends(world(up.slice(0, 3)), lib, T)).toEqual([]); expect(verdict(world([]), lib, T).title).toBe('Nothing here yet'); });
  it('calls flat what is flat', () => { const flat = [0, 1, 2, 3, 4, 5].map((i) => mkSession(50 - i * 9, [mkLog('bench-press', [{ lb: 135, reps: 5 + (i % 2), rir: 2 }])])); expect(trends(world(flat), lib, T)[0].state).toBe('flat'); });
  it('time off does not break a run of kept weeks', () => { const s = [3, 5, 17, 19].map((a) => mkSession(a, [])); const d = world(s); expect(keptWeeks(d, T)).toBe(1); d.away = [{ id: 'a', from: '2027-02-15', to: '2027-02-21', kind: 'away' }]; expect(keptWeeks(d, T)).toBe(2); });
});
