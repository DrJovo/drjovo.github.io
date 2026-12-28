import type { V1Data } from '../../src/store/migrate';
import { V1_STORES } from '../../src/store/migrate';
import { LB } from '../../src/domain/units';

/** A made-up v1 athlete, small enough to reason about by hand. */
export function v1Fixture(): V1Data {
  const set = (reps: number, lb: number, rir?: number, target = 2, kind = 'working') => ({ kind, planned: { kind, reps, load: lb * LB, rir: target, restSec: 120 }, actual: { reps, load: lb * LB, ...(rir == null ? {} : { rir }) }, done: true });
  const d = Object.fromEntries(V1_STORES.map((k) => [k, []])) as unknown as V1Data;
  d.profile = { name: 'Sam', age: 30, experience: 'novice', equipment: ['barbell', 'rack', 'bench'], trainingDays: [1, 4], sessionMinutes: 45, bodyweightKg: 80, likes: ['bench-press'], dislikes: [], cannotDo: [] };
  d.settings = { units: 'lb', theme: 'dark', restSound: true, barKg: 45 * LB, barbellIncrementKg: 5 * LB }; d.meta = { createdAt: '2026-10-01T08:00:00.000Z' };
  d.sessions = [
    { id: 's1', date: '2026-10-05', status: 'completed', startedAt: '2026-10-05T17:00:00.000Z', finishedAt: '2026-10-05T17:40:00.000Z', durationMin: 40, sessionRpe: 7, planned: { name: 'Upper A', exercises: [{ id: 'p1', scheme: { repsMin: 5, repsMax: 8, restSec: 150 } }] },
      exercises: [{ id: 'e1', exerciseId: 'bench-press', plannedId: 'p1', role: 'main', sets: [set(8, 45, undefined, 2, 'warmup'), set(8, 95, 2), set(8, 95, 1), { ...set(8, 95), done: false }] }] },
    { id: 's2', date: '2026-10-08', status: 'completed', startedAt: '2026-10-08T17:00:00.000Z', durationMin: 1, planned: { name: 'Lower A' },
      exercises: [{ id: 'e2', exerciseId: 'back-squat', role: 'main', sets: [set(5, 135, 2), set(5, 135, 2), set(5, 135, 2), set(5, 135, 2)] }, { id: 'e3', exerciseId: 'plank', role: 'core', pain: { severity: 'pain', at: '2026-10-08T17:30:00.000Z' }, sets: [{ kind: 'working', planned: { seconds: 30 }, actual: { seconds: 40 }, done: true }] }] },
  ];
  d.readiness = [{ id: '2026-10-05', date: '2026-10-05', sleep: 2, energy: 2, stress: 2, soreness: 3 }];
  d.goals = [{ id: 'g1', kind: 'strength', title: 'Stronger', priority: 4, status: 'active' }, { id: 'g2', kind: 'specific', title: '10 pull-ups', status: 'active', createdAt: '2026-10-01T08:00:00.000Z', target: { metric: 'reps', exerciseId: 'pull-up', value: 10, targetDate: '2027-03-01' } }];
  d.benchmarks = [{ id: 'b1', benchmarkId: 'max-pushups', date: '2026-10-02', value: 21 }]; d.bodyweights = [{ id: 'w1', date: '2026-10-02', kg: 80 }];
  d.injuries = [{ id: 'i1', presetId: 'ankle-sprain', side: 'left', startedOn: '2026-09-01', status: 'active', checkIns: [{ date: '2026-10-01', at: '2026-10-01T08:00:00.000Z', pain: 2 }] }];
  return d;
}
