import { describe, expect, it } from 'bun:test';
import type { Exercise } from '../db/schema.ts';
import type { LiftUserProfile } from './training-profile.ts';
import {
  findSubstituteExercise,
  getBenchmarkSeedWeight,
  isExerciseAvoided,
  recordExercisePreference,
} from './training-profile.ts';

const squat: Exercise = {
  id: 'ex_squat',
  name: 'Back squat',
  muscle_group: 'legs',
  default_unit: 'kg',
  equipment: 'barbell',
  movement_pattern: 'squat',
  source: 'builtin',
};

const goblet: Exercise = {
  id: 'ex_goblet',
  name: 'Goblet squat',
  muscle_group: 'legs',
  default_unit: 'kg',
  equipment: 'dumbbell',
  movement_pattern: 'squat',
  source: 'builtin',
};

const baseProfile: LiftUserProfile = {
  name: 'Athlete',
  goal: 'strength',
  daysPerWeek: 3,
  sports: ['lift'],
  equipment: 'full-gym',
  constraints: [],
  exercisePreferences: [],
  strengthProfile: {
    strongestPatterns: ['horizontal-push'],
    weakestPatterns: ['squat'],
    benchmarks: [{ pattern: 'squat', weight: 90, reps: 5, unit: 'kg', confidence: 'user-entered' }],
    targets: [{ label: 'Squat 120kg', pattern: 'squat' }],
  },
};

describe('training profile helpers', () => {
  it('marks an exercise as avoided after a preference is recorded', () => {
    const next = recordExercisePreference(baseProfile, {
      exercise: squat,
      action: 'avoid',
      reason: 'dislike',
      now: '2026-06-25T10:00:00.000Z',
    });
    expect(isExerciseAvoided(squat, next)).toBe(true);
  });

  it('finds a same-pattern substitute that is not avoided', () => {
    const next = recordExercisePreference(baseProfile, {
      exercise: squat,
      action: 'avoid',
      reason: 'pain',
      now: '2026-06-25T10:00:00.000Z',
    });
    expect(findSubstituteExercise([squat, goblet], squat, next)?.id).toBe('ex_goblet');
  });

  it('uses pattern benchmarks to seed first-session weight', () => {
    expect(getBenchmarkSeedWeight(squat, baseProfile)).toBe(90);
  });
});
