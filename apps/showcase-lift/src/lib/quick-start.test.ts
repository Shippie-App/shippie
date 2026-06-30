import { describe, expect, it } from 'bun:test';
import { DEFAULT_QUICK_PROFILE, pickQuickStartExercise } from './quick-start.ts';
import type { Exercise } from '../db/schema.ts';

function ex(partial: Partial<Exercise> & { id: string }): Exercise {
  return {
    name: partial.id,
    muscle_group: 'legs',
    default_unit: 'kg',
    ...partial,
  } as Exercise;
}

describe('pickQuickStartExercise', () => {
  it('returns null for an empty library', () => {
    expect(pickQuickStartExercise([])).toBeNull();
  });

  it('prefers a barbell squat when present', () => {
    const list = [
      ex({ id: 'push', movement_pattern: 'horizontal-push', equipment: 'barbell' }),
      ex({ id: 'goblet', movement_pattern: 'squat', equipment: 'dumbbell' }),
      ex({ id: 'back-squat', movement_pattern: 'squat', equipment: 'barbell' }),
    ];
    expect(pickQuickStartExercise(list)?.id).toBe('back-squat');
  });

  it('falls back to any squat-pattern lift', () => {
    const list = [
      ex({ id: 'press', movement_pattern: 'vertical-push', equipment: 'barbell' }),
      ex({ id: 'goblet', movement_pattern: 'squat', equipment: 'dumbbell' }),
    ];
    expect(pickQuickStartExercise(list)?.id).toBe('goblet');
  });

  it('falls back to the first exercise when no squat exists', () => {
    const list = [
      ex({ id: 'first', movement_pattern: 'hinge', equipment: 'barbell' }),
      ex({ id: 'second', movement_pattern: 'core', equipment: 'bodyweight' }),
    ];
    expect(pickQuickStartExercise(list)?.id).toBe('first');
  });
});

describe('DEFAULT_QUICK_PROFILE', () => {
  it('is a lift-only, no-questions default that is safe to normalize', () => {
    expect(DEFAULT_QUICK_PROFILE.sports).toEqual(['lift']);
    expect(DEFAULT_QUICK_PROFILE.constraints).toEqual([]);
    expect(DEFAULT_QUICK_PROFILE.strengthProfile?.benchmarks).toEqual([]);
  });
});
