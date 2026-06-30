import { describe, expect, it } from 'bun:test';
import type { Exercise } from '../db/schema.ts';
import type { LiftUserProfile } from './training-profile.ts';
import { buildPersonalizedPlan, selectSessionExercises } from './coach-plan.ts';

const exercises: Exercise[] = [
  { id: 'ex_squat', name: 'Back squat', muscle_group: 'legs', default_unit: 'kg', equipment: 'barbell', movement_pattern: 'squat', source: 'builtin' },
  { id: 'ex_goblet', name: 'Goblet squat', muscle_group: 'legs', default_unit: 'kg', equipment: 'dumbbell', movement_pattern: 'squat', source: 'builtin' },
  { id: 'ex_bench', name: 'Bench press', muscle_group: 'chest', default_unit: 'kg', equipment: 'barbell', movement_pattern: 'horizontal-push', source: 'builtin' },
  { id: 'ex_pushup', name: 'Push-up', muscle_group: 'chest', default_unit: 'kg', equipment: 'bodyweight', movement_pattern: 'horizontal-push', source: 'builtin' },
  { id: 'ex_row', name: 'Barbell row', muscle_group: 'back', default_unit: 'kg', equipment: 'barbell', movement_pattern: 'horizontal-pull', source: 'builtin' },
  { id: 'ex_pullup', name: 'Pull-up', muscle_group: 'back', default_unit: 'kg', equipment: 'bodyweight', movement_pattern: 'vertical-pull', source: 'builtin' },
  { id: 'ex_rdl', name: 'Romanian deadlift', muscle_group: 'glutes', default_unit: 'kg', equipment: 'barbell', movement_pattern: 'hinge', source: 'builtin' },
  { id: 'ex_plank', name: 'Plank', muscle_group: 'core', default_unit: 'kg', equipment: 'bodyweight', movement_pattern: 'core', source: 'builtin' },
];

const profile: LiftUserProfile = {
  name: 'Athlete',
  goal: 'strength',
  daysPerWeek: 3,
  sports: ['lift'],
  equipment: 'barbell',
  constraints: [],
  exercisePreferences: [],
  strengthProfile: {
    strongestPatterns: ['horizontal-push'],
    weakestPatterns: ['squat'],
    benchmarks: [],
    targets: [{ label: 'Squat 120kg', pattern: 'squat' }],
  },
};

describe('coach plan builder', () => {
  it('biases selected exercises toward weak movement patterns', () => {
    const selected = selectSessionExercises(exercises, profile, 'upper');
    expect(selected[0]?.movement_pattern).toBe('squat');
  });

  it('respects avoided exercise preferences when selecting templates', () => {
    const selected = selectSessionExercises(
      exercises,
      {
        ...profile,
        exercisePreferences: [{
          exerciseId: 'ex_squat',
          pattern: 'squat',
          action: 'avoid',
          reason: 'pain',
          createdAt: '2026-06-25T10:00:00.000Z',
        }],
      },
      'full',
    );
    expect(selected.some((exercise) => exercise.id === 'ex_squat')).toBe(false);
  });

  it('fills longer sessions with safe fallback patterns after constraints', () => {
    const selected = selectSessionExercises(
      exercises,
      {
        ...profile,
        sessionLengthMinutes: 60,
        strengthProfile: {
          ...profile.strengthProfile!,
          weakestPatterns: ['vertical-push', 'vertical-pull'],
        },
        constraints: [{
          id: 'constraint_shoulder',
          area: 'shoulder',
          rule: 'overhead',
          status: 'current',
        }],
      },
      'deadlift-press-pull',
    );
    expect(selected).toHaveLength(4);
    expect(selected.some((exercise) => exercise.movement_pattern === 'vertical-push')).toBe(false);
  });

  it('builds concrete templates and program rows from the profile', () => {
    const built = buildPersonalizedPlan({
      profile,
      exercises,
      now: new Date('2026-06-25T10:00:00.000Z'),
      planId: 'plan_test',
    });
    expect(built.templates.length).toBeGreaterThan(0);
    expect(built.rows.sessions.some((session) => session.template_id.startsWith('tpl_plan_test'))).toBe(true);
    expect(built.coachLine).toContain('Squat');
  });

  it('persists requested days and session length into generated program sessions', () => {
    const built = buildPersonalizedPlan({
      profile: { ...profile, daysPerWeek: 4, sessionLengthMinutes: 60 },
      exercises,
      now: new Date('2026-06-25T10:00:00.000Z'),
      planId: 'plan_4day',
    });
    expect(built.rows.sessions).toHaveLength(4);
    expect(built.rows.sessions.map((session) => session.day_index)).toEqual([0, 1, 3, 5]);
    for (const session of built.rows.sessions) {
      const meta = JSON.parse(session.target_meta_json ?? '{}') as { duration_s?: number };
      expect(meta.duration_s).toBe(3600);
    }
  });
});
