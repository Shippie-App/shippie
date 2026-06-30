import type { PlanRequest } from '../engine/types.ts';
import type { Exercise, Unit } from '../db/schema.ts';

export type MovementPattern =
  | 'squat'
  | 'hinge'
  | 'horizontal-push'
  | 'vertical-push'
  | 'horizontal-pull'
  | 'vertical-pull'
  | 'single-leg'
  | 'core'
  | 'conditioning';

export type ExperienceLevel = 'new' | 'returning' | 'consistent' | 'advanced';
export type EquipmentAccess = 'bodyweight' | 'dumbbells' | 'barbell' | 'machines' | 'full-gym';
export type CoachingStyle = 'direct' | 'encouraging' | 'technical';
export type ConstraintArea = 'shoulder' | 'knee' | 'back' | 'hip' | 'wrist' | 'ankle' | 'other';
export type ConstraintRule = 'avoid' | 'light' | 'range' | 'overhead' | 'impact';
export type ConstraintStatus = 'current' | 'recurring' | 'old';
export type PreferenceAction = 'avoid' | 'keep-light' | 'swap';
export type PreferenceReason = 'dislike' | 'pain' | 'equipment' | 'technical' | 'boring';

export interface TrainingConstraint {
  id: string;
  area: ConstraintArea;
  rule: ConstraintRule;
  status: ConstraintStatus;
  notes?: string | null;
}

export interface ExercisePreference {
  exerciseId?: string | null;
  pattern?: MovementPattern | null;
  action: PreferenceAction;
  reason: PreferenceReason;
  notes?: string | null;
  createdAt: string;
}

export interface StrengthBenchmark {
  pattern: MovementPattern;
  exerciseId?: string | null;
  weight?: number | null;
  reps?: number | null;
  unit?: Unit | null;
  confidence: 'user-entered' | 'estimated' | 'unknown';
}

export interface StrengthTarget {
  label: string;
  pattern?: MovementPattern | null;
  targetWeight?: number | null;
  targetReps?: number | null;
  deadline?: string | null;
}

export interface StrengthProfile {
  strongestPatterns: MovementPattern[];
  weakestPatterns: MovementPattern[];
  benchmarks: StrengthBenchmark[];
  targets: StrengthTarget[];
}

export interface LiftUserProfile {
  name: string;
  goal: PlanRequest['goal'];
  goalDetail?: string | null;
  daysPerWeek: number;
  sessionLengthMinutes?: number | null;
  sports: PlanRequest['sports'];
  bodyweight?: number | null;
  bodyweightUnit?: Unit;
  experienceLevel?: ExperienceLevel;
  equipment?: EquipmentAccess;
  coachingStyle?: CoachingStyle;
  constraints?: TrainingConstraint[];
  exercisePreferences?: ExercisePreference[];
  strengthProfile?: StrengthProfile;
}

export const MOVEMENT_PATTERN_LABELS: Record<MovementPattern, string> = {
  squat: 'Squat',
  hinge: 'Hinge',
  'horizontal-push': 'Pressing',
  'vertical-push': 'Overhead press',
  'horizontal-pull': 'Rows',
  'vertical-pull': 'Pull-ups',
  'single-leg': 'Single leg',
  core: 'Core',
  conditioning: 'Conditioning',
};

export const MOVEMENT_PATTERNS: MovementPattern[] = [
  'squat',
  'hinge',
  'horizontal-push',
  'vertical-push',
  'horizontal-pull',
  'vertical-pull',
  'single-leg',
  'core',
  'conditioning',
];

export function profileToPlanRequest(
  profile: LiftUserProfile,
  now: string,
  startDate?: string | null,
): PlanRequest {
  return {
    goal: profile.goal,
    daysPerWeek: profile.daysPerWeek,
    sessionLengthMinutes: profile.sessionLengthMinutes ?? null,
    sports: profile.sports,
    startDate: startDate ?? null,
    now,
  };
}

export function normalizeProfile(profile: LiftUserProfile): LiftUserProfile {
  return {
    ...profile,
    name: profile.name?.trim() || 'Athlete',
    daysPerWeek: Math.max(1, Math.min(7, profile.daysPerWeek || 3)),
    sports: profile.sports.length > 0 ? profile.sports : ['lift'],
    sessionLengthMinutes: profile.sessionLengthMinutes ?? 45,
    bodyweightUnit: profile.bodyweightUnit ?? 'kg',
    experienceLevel: profile.experienceLevel ?? 'returning',
    equipment: profile.equipment ?? 'full-gym',
    coachingStyle: profile.coachingStyle ?? 'direct',
    constraints: profile.constraints ?? [],
    exercisePreferences: profile.exercisePreferences ?? [],
    strengthProfile: {
      strongestPatterns: profile.strengthProfile?.strongestPatterns ?? [],
      weakestPatterns: profile.strengthProfile?.weakestPatterns ?? [],
      benchmarks: profile.strengthProfile?.benchmarks ?? [],
      targets: profile.strengthProfile?.targets ?? [],
    },
  };
}

export function exercisePattern(exercise: Pick<Exercise, 'name' | 'lineage_id' | 'movement_pattern'>): MovementPattern | null {
  if (exercise.movement_pattern && isMovementPattern(exercise.movement_pattern)) {
    return exercise.movement_pattern;
  }

  const name = exercise.name.toLowerCase();
  if (name.includes('squat') || name.includes('leg press')) return 'squat';
  if (name.includes('deadlift') || name.includes('romanian') || name.includes('hip thrust') || name.includes('back extension')) return 'hinge';
  if (name.includes('bench') || name.includes('dip') || name.includes('push-up') || name.includes('chest press')) return 'horizontal-push';
  if (name.includes('overhead') || name.includes('landmine')) return 'vertical-push';
  if (name.includes('row')) return 'horizontal-pull';
  if (name.includes('pull-up') || name.includes('pulldown')) return 'vertical-pull';
  if (name.includes('split squat') || name.includes('lunge')) return 'single-leg';
  if (name.includes('plank') || name.includes('carry')) return 'core';
  return null;
}

export function isExerciseAvoided(exercise: Exercise, profile: LiftUserProfile): boolean {
  const normalized = normalizeProfile(profile);
  const preferences = normalized.exercisePreferences ?? [];
  const pattern = exercisePattern(exercise);
  const hasExerciseAvoid = preferences.some((pref) =>
    pref.action === 'avoid' && pref.exerciseId === exercise.id,
  );
  if (hasExerciseAvoid) return true;

  if (pattern && preferences.some((pref) =>
    pref.action === 'avoid' && !pref.exerciseId && pref.pattern === pattern,
  )) {
    return true;
  }

  return pattern ? shouldAvoidPattern(pattern, normalized) : false;
}

export function isEquipmentAvailable(exercise: Exercise, profile: LiftUserProfile): boolean {
  const equipment = (exercise.equipment ?? 'bodyweight').toLowerCase();
  const access = normalizeProfile(profile).equipment ?? 'full-gym';
  if (access === 'full-gym') return true;
  if (equipment === 'bodyweight') return true;
  if (access === 'dumbbells') return equipment === 'dumbbell';
  if (access === 'barbell') return equipment === 'barbell' || equipment === 'dumbbell';
  if (access === 'machines') return equipment === 'machine' || equipment === 'dumbbell';
  return equipment === 'bodyweight';
}

export function findSubstituteExercise(
  exercises: Exercise[],
  current: Exercise,
  profile: LiftUserProfile,
): Exercise | null {
  const pattern = exercisePattern(current);
  if (!pattern) return null;

  const candidates = exercises
    .filter((exercise) => exercise.id !== current.id)
    .filter((exercise) => exercisePattern(exercise) === pattern)
    .filter((exercise) => isEquipmentAvailable(exercise, profile))
    .filter((exercise) => !isExerciseAvoided(exercise, profile));

  return candidates[0] ?? null;
}

export function getBenchmarkSeedWeight(exercise: Exercise, profile: LiftUserProfile): number | null {
  const normalized = normalizeProfile(profile);
  const pattern = exercisePattern(exercise);
  if (!pattern) return null;

  const exact = normalized.strengthProfile?.benchmarks.find((benchmark) =>
    benchmark.exerciseId === exercise.id && typeof benchmark.weight === 'number',
  );
  if (exact?.weight != null) return exact.weight;

  const byPattern = normalized.strengthProfile?.benchmarks.find((benchmark) =>
    benchmark.pattern === pattern && typeof benchmark.weight === 'number',
  );
  return byPattern?.weight ?? null;
}

export function recordExercisePreference(
  profile: LiftUserProfile,
  input: {
    exercise: Exercise;
    action: PreferenceAction;
    reason: PreferenceReason;
    notes?: string | null;
    now: string;
  },
): LiftUserProfile {
  const normalized = normalizeProfile(profile);
  const preferences = normalized.exercisePreferences ?? [];
  const pattern = exercisePattern(input.exercise);
  const nextPreference: ExercisePreference = {
    exerciseId: input.exercise.id,
    pattern,
    action: input.action,
    reason: input.reason,
    notes: input.notes ?? null,
    createdAt: input.now,
  };

  return {
    ...normalized,
    exercisePreferences: [
      nextPreference,
      ...preferences.filter((pref) => pref.exerciseId !== input.exercise.id),
    ],
  };
}

export function buildProfileCoachLine(profile: LiftUserProfile): string {
  const normalized = normalizeProfile(profile);
  const weak = normalized.strengthProfile?.weakestPatterns ?? [];
  const strong = normalized.strengthProfile?.strongestPatterns ?? [];
  const constraints = normalized.constraints ?? [];
  const parts: string[] = [];

  if (weak.length > 0) {
    parts.push(`Biasing this block toward ${formatPatternList(weak)}.`);
  }
  if (strong.length > 0) {
    parts.push(`Keeping ${formatPatternList(strong)} ticking without over-feeding it.`);
  }
  if (constraints.length > 0) {
    parts.push('Exercise choices respect your avoid/light rules.');
  }
  return parts.join(' ') || 'Built from your goal, schedule, equipment, and recent training.';
}

export function formatPatternList(patterns: MovementPattern[]): string {
  return patterns.map((pattern) => MOVEMENT_PATTERN_LABELS[pattern]).join(', ');
}

function shouldAvoidPattern(pattern: MovementPattern, profile: LiftUserProfile): boolean {
  const constraints = profile.constraints ?? [];
  return constraints.some((constraint) => {
    if (constraint.rule === 'overhead') return pattern === 'vertical-push';
    if (constraint.rule === 'impact') return pattern === 'conditioning';
    if (constraint.rule !== 'avoid') return false;
    return patternsForArea(constraint.area).includes(pattern);
  });
}

function patternsForArea(area: ConstraintArea): MovementPattern[] {
  switch (area) {
    case 'shoulder':
      return ['vertical-push', 'horizontal-push'];
    case 'knee':
      return ['squat', 'single-leg', 'conditioning'];
    case 'back':
      return ['hinge', 'squat'];
    case 'hip':
      return ['hinge', 'squat', 'single-leg'];
    case 'wrist':
      return ['horizontal-push', 'vertical-push'];
    case 'ankle':
      return ['single-leg', 'conditioning'];
    case 'other':
      return [];
  }
}

function isMovementPattern(value: string): value is MovementPattern {
  return (MOVEMENT_PATTERNS as string[]).includes(value);
}
