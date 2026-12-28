import type { AppData, CoachState, Place, Profile, Stamp } from '../domain/types';
import { defaultSettings } from '../domain/units';

export const FULL_GYM = ['barbell', 'rack', 'bench', 'dumbbell', 'kettlebell', 'cable', 'machine', 'smith', 'trap_bar', 'ez_bar', 'landmine', 'pullup_bar', 'dip_station', 'band', 'medicine_ball', 'box', 'ab_wheel', 'ghd', 'plate', 'treadmill', 'bike', 'rower', 'elliptical', 'stair_climber', 'jump_rope', 'open_space', 'wall', 'mat', 'foam_roller'];
export const PLACE_PRESETS: Place[] = [
  { id: 'gym', name: 'Gym', equipment: FULL_GYM },
  { id: 'room', name: 'Dorm or bedroom', equipment: ['wall', 'mat', 'backpack'], quiet: true },
  { id: 'home', name: 'Home', equipment: ['dumbbell', 'band', 'wall', 'mat', 'backpack'] },
  { id: 'outdoors', name: 'Outdoors', equipment: ['open_space', 'pullup_bar', 'track', 'wall'] },
  { id: 'nothing', name: 'Nothing at all', equipment: ['wall'] },
];
export const defaultProfile = (): Profile => ({
  experience: 'novice', goals: [{ id: 'strength', kind: 'strength', weight: 3 }, { id: 'hypertrophy', kind: 'hypertrophy', weight: 2 }], days: [1, 3, 5], minutes: 50,
  places: PLACE_PRESETS.map((p) => ({ ...p })), placeId: 'gym', likes: [], bans: [], locks: [], cannot: [], push: 'push', style: 'balanced', weekMin: 2, weekStretch: 4, setupNotes: {},
});
export const emptyCoach = (): CoachState => ({ said: [], muted: [], styles: {}, answers: {}, asked: {}, forgotten: [] });
export const emptyData = (now: Stamp): AppData => ({
  profile: defaultProfile(), settings: defaultSettings(), plan: null, coach: emptyCoach(), meta: { schema: 4, createdAt: now }, active: null, booking: null,
  sessions: [], events: [], injuries: [], commitments: [], checkins: [], facts: [], forecasts: [], marks: [], weights: [], custom: [], away: [], archive: [],
});
