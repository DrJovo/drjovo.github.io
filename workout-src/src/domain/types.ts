/** Local calendar date, YYYY-MM-DD. */
export type Day = string;
/** UTC moment, ISO 8601. */
export type Stamp = string;
export type Units = 'lb' | 'kg';
export type PushLevel = 'steady' | 'push' | 'relentless';
export type Experience = 'new' | 'novice' | 'intermediate' | 'advanced';
export type Role = 'power' | 'main' | 'secondary' | 'accessory' | 'core' | 'rehab' | 'conditioning' | 'mobility' | 'skill';

export interface Exercise {
  id: string; name: string; aliases: string[]; modality: string; pattern: string; family: string;
  primary: string[]; secondary: string[]; equipment: string[]; difficulty: number;
  measurement: 'weight_reps' | 'timed' | 'bodyweight_reps' | 'hold' | 'reps_only' | 'cardio' | 'intervals' | 'distance_load' | 'sprint' | 'assisted_reps';
  loading: 'none' | 'bodyweight' | 'barbell' | 'dumbbell_pair' | 'cable' | 'machine' | 'bodyweight_plus' | 'dumbbell_single' | 'plate_loaded' | 'kettlebell' | 'band' | 'assisted';
  laterality: 'bilateral' | 'unilateral' | 'alternating'; strategy: string; repRange?: [number, number];
  fatigue: { systemic: number; local: number; axial: number }; goals: string[]; tags: string[]; stresses: string[];
  progressions: string[]; regressions: string[]; substitutes: string[];
  strengthRef?: { family: string; ratio: number }; bodyweightFraction?: number; custom?: boolean;
}
export interface ExerciseText {
  description: string; setup: string[]; steps: string[]; cues: string[]; breathing?: string; mistakes: string[]; safety: string[];
}

/** How a logged number got there. "accepted" means Done was tapped without touching it. */
export type Entry = 'accepted' | 'adjusted' | 'typed' | 'migrated';
export type Quality = 'normal' | 'suspicious' | 'pain' | 'technique';
/** null rir always means "not rated". v1 pre-filled effort with the target, so those values are only weak evidence. */
export type RirSource = 'rated' | 'v1' | 'v1-maybe-default';

export interface SetTarget { reps?: number; repsMax?: number; /** As many good reps as he has, up to repsMax. */ open?: boolean; kg?: number; sec?: number; meters?: number; minutes?: number; rir?: number }
export interface SetLog {
  id: string; kind: 'warmup' | 'work'; target: SetTarget; done: boolean;
  reps?: number; kg?: number; sec?: number; meters?: number; minutes?: number;
  rir: number | null; rirSource?: RirSource; failed?: boolean; entry?: Entry; quality: Quality; doneAt?: Stamp;
}
export type PainLevel = 1 | 2 | 3;
export interface PainReport { level: PainLevel; region?: string; at: Stamp }
export type SwapReason = 'taken' | 'missing' | 'hurts' | 'dislike' | 'other';
export interface ExerciseLog {
  id: string; exerciseId: string; role: Role; sets: SetLog[]; restSec: number;
  repRange?: [number, number]; group?: string; pain?: PainReport; note?: string; skipped?: boolean;
  swappedFrom?: string; swapReason?: SwapReason; rx?: Prescription; /** A set starts every so many seconds. */ every?: number;
}
export type SessionKind = 'plan' | 'quick' | 'activity' | 'skill';
export interface Session {
  id: string; day: Day; name: string; kind: SessionKind; status: 'done' | 'partial'; startedAt: Stamp; finishedAt?: Stamp;
  minutes?: number; planId?: string; templateId?: string; placeId?: string; exercises: ExerciseLog[];
  effort?: number; note?: string; deload?: boolean; /** Written once at the finish, so it reads the same later. */ headline?: { title: string; detail: string }; suspicious?: boolean; source?: 'v1'; format?: string;
  activity?: { type: string; minutes: number; meters?: number; climbM?: number; packKg?: number; impacts?: number };
}

export type Action = 'start' | 'load-up' | 'reps-up' | 'hold' | 'ease' | 'comeback' | 'deload' | 'pain-hold' | 'harder-variant';
export interface Prescription {
  action: Action; reason: string; limits: string[]; evidence: string[];
  sets: SetTarget[]; forecast?: { reps: number; sd: number; naive: number };
}

export interface Place { id: string; name: string; equipment: string[]; quiet?: boolean }
export interface Goal { id: string; kind: string; weight: number }
export interface Restriction { id: string; label: string; scope: 'stress' | 'pattern' | 'exercise' | 'muscle'; ref: string }
export interface Profile {
  name?: string; age?: number; heightCm?: number; kg?: number; sex?: string; experience: Experience; goals: Goal[];
  days: number[]; minutes: number; places: Place[]; placeId: string; likes: string[]; bans: string[]; locks: string[];
  cannot: Restriction[]; push: PushLevel; style: string; /** Muscles that get a quarter more work. */ more?: string[]; weekMin: number; weekStretch: number; setupNotes: Record<string, string>;
}
export interface Settings {
  units: Units; theme: 'system' | 'light' | 'dark'; text: 'standard' | 'large'; sound: boolean; awake: boolean; haptics: boolean;
  talk: 'quiet' | 'normal' | 'talkative'; barKg: number; plates: number[]; dumbbellStepKg: number; machineStepKg: number; demo?: boolean;
}
export interface CheckIn {
  id: string; day: Day; at: Stamp; feel: 'good' | 'okay' | 'rough'; sleep?: number; energy?: number; stress?: number; soreness?: number;
  ill?: 'mild' | 'fever'; warning?: boolean; source?: 'v1';
}
export interface InjuryCheck { day: Day; at: Stamp; pain: number; worseNextMorning?: boolean; note?: string }
export interface Injury {
  id: string; presetId?: string; region: string; side: 'left' | 'right' | 'both' | 'none'; startedOn: Day;
  status: 'active' | 'resolved'; resolvedOn?: Day; checks: InjuryCheck[]; note?: string; seen?: boolean;
}
export interface Commitment {
  id: string; title: string; metric: 'reps' | 'load' | 'mark' | 'sessions'; exerciseId?: string; markId?: string; value: number;
  by: Day; madeOn: Day; status: 'active' | 'met' | 'dropped' | 'missed'; closedOn?: Day; history: { on: Day; value: number; by: Day }[];
}
export interface Fact { id: string; kind: string; value: string; source: 'told' | 'confirmed' | 'import'; at: Stamp; exerciseId?: string }
export interface Forecast {
  id: string; day: Day; sessionId: string; exerciseId: string; kg: number; reps: number; sd: number; naive: number;
  call?: number; actual?: number;
}
export interface Mark { id: string; markId: string; day: Day; value: number }
export interface Weight { id: string; day: Day; kg: number }
export interface Ev { id: string; at: Stamp; day: Day; type: string; ref?: string; data?: Record<string, unknown> }
export interface Archive { id: string; rows: unknown[] }

export interface Slot { id: string; role: Role; patterns: string[]; exerciseId: string; sets: number; repRange: [number, number]; restSec: number; locked?: boolean }
export interface DayTemplate { id: string; name: string; focus: string; slots: Slot[] }
export interface Plan {
  id: string; name: string; createdOn: Day; startDay: Day; style: string; templates: DayTemplate[]; days: number[];
  /** Weekday number to template id. */
  week: Record<number, string>; blockStart: Day; blockWeeks: number; block: number; targets: Record<string, number>; notes: string[];
  moves: Record<Day, string | null>; anchors: string[];
}
export interface Away { id: string; from: Day; to: Day; kind: 'away' | 'exams' | 'sick' | 'event'; placeId?: string; note?: string }
export interface Booking { day: Day; time: string; first: string; madeOn: Day }

export interface CoachState {
  said: { id: string; type: string; day: Day; text: string; head: string }[];
  muted: string[]; styles: Record<string, { hit: number; miss: number }>; answers: Record<string, { value: string; day: Day }>;
  asked: Record<string, Day>; forgotten: string[]; pending?: { style: string; at: Stamp; day: Day };
}
export interface Meta { schema: number; createdAt: Stamp; v1?: { at: Stamp; sessions: number; sets: number; from: 'device' | 'file' }; lastBackup?: Stamp; backupCount?: number; onboarded?: boolean; upgradeSeen?: boolean }
export interface Active {
  session: Session; at: number; phase: 'warmup' | 'set' | 'rest'; restFrom?: number; restUntil?: number; hardStop?: number; startedMs: number;
  updatedAt: number; undo: string[]; dropped?: string[]; warmupDrills?: string[]; notes?: string[];
  /** What he typed for the set in front of him, before Done. */ draft?: { kg?: number; reps?: number; sec?: number };
  /** When a timed hold started. */ holdFrom?: number; /** The set waiting for an effort rating. */ rate?: string; /** One-tap offer to change the remaining sets. */ offer?: { kg: number; dir: 'up' | 'down' };
}

export interface AppData {
  profile: Profile; settings: Settings; plan: Plan | null; coach: CoachState; meta: Meta; active: Active | null; booking: Booking | null;
  sessions: Session[]; events: Ev[]; injuries: Injury[]; commitments: Commitment[]; checkins: CheckIn[]; facts: Fact[];
  forecasts: Forecast[]; marks: Mark[]; weights: Weight[]; custom: Exercise[]; away: Away[]; archive: Archive[];
}
export const COLLECTIONS = ['sessions', 'events', 'injuries', 'commitments', 'checkins', 'facts', 'forecasts', 'marks', 'weights', 'custom', 'away', 'archive'] as const;
export const SINGLES = ['profile', 'settings', 'plan', 'coach', 'meta', 'active', 'booking'] as const;
export type Collection = (typeof COLLECTIONS)[number];
export type Single = (typeof SINGLES)[number];
