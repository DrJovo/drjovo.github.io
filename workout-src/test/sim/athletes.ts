import type { AppData } from '../../src/domain/types';
import { addDays } from '../../src/domain/util';
import { START, type Athlete } from './athlete';
const injury = (d: AppData) => { d.injuries.push({ id: 'ankle', region: 'ankle', side: 'left', startedOn: '2026-05-28', status: 'active', checks: [] }); };
export const ATHLETES: Athlete[] = [
  { name: 'New lifter, honest', profile: { experience: 'new', days: [1, 4, 6] }, years: 0, says: 0 },
  { name: 'Says 2 left when 5 remain', says: -3, rates: 1 },
  { name: 'Never rates effort', rates: 0 },
  { name: 'Failure every set', toFailure: true, says: 0, profile: { push: 'relentless', days: [1, 2, 3, 4, 5] } },
  { name: 'Two weeks on, two off', adherence: (n) => Math.floor(n / 14) % 2 === 0 },
  { name: 'Plans five, does two', profile: { days: [1, 2, 3, 4, 5] }, adherence: (_n, r) => r() < 0.4 },
  { name: 'Dorm only, no equipment', profile: { placeId: 'room' } },
  { name: 'Gym, travel, home', setup: (d) => { d.away.push({ id: 'a', from: addDays(START, 70), to: addDays(START, 98), kind: 'away', placeId: 'nothing' }, { id: 'b', from: addDays(START, 99), to: addDays(START, 140), kind: 'away', placeId: 'home' }); } },
  { name: 'Ankle flares on impact', setup: injury, profile: { style: 'athletic' }, pain: (_n, ex, r) => (ex.stresses.includes('impact') && r() < 0.6 ? 2 : 0) },
  { name: 'Exams, then illness', setup: (d) => { d.away.push({ id: 'x', from: addDays(START, 98), to: addDays(START, 111), kind: 'exams' }); }, ill: (n) => (n >= 112 && n < 118 ? 'fever' : null) },
  { name: 'Advanced lifter', profile: { experience: 'advanced', days: [1, 2, 4, 5], minutes: 75 }, years: 6, talent: 1.1 },
  { name: 'Chaotic input', chaos: true, rates: 0.4, noise: 0.05 },
  { name: 'Sore shoulder now and then', pain: (_n, ex, r) => (ex.stresses.includes('overhead') && r() < 0.08 ? 2 : 0) },
];
