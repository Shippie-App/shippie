import { describe, expect, it } from 'bun:test';
import { shouldRestoreLegacyOnboarding } from './onboarding-migration.ts';

const base = {
  onboardingFlag: null,
  hasOpenWorkout: false,
  recentWorkoutCount: 0,
  customTemplateCount: 0,
  customProgramCount: 0,
};

describe('shouldRestoreLegacyOnboarding', () => {
  it('does not skip onboarding for a true first run with only seeded data', () => {
    expect(shouldRestoreLegacyOnboarding(base)).toBe(false);
  });

  it('restores onboarding for existing workout history', () => {
    expect(shouldRestoreLegacyOnboarding({ ...base, recentWorkoutCount: 1 })).toBe(true);
  });

  it('restores onboarding for an active workout', () => {
    expect(shouldRestoreLegacyOnboarding({ ...base, hasOpenWorkout: true })).toBe(true);
  });

  it('restores onboarding for custom plans or templates', () => {
    expect(shouldRestoreLegacyOnboarding({ ...base, customTemplateCount: 1 })).toBe(true);
    expect(shouldRestoreLegacyOnboarding({ ...base, customProgramCount: 1 })).toBe(true);
  });

  it('respects an explicit onboarding decision, including rebuild-plan resets', () => {
    expect(shouldRestoreLegacyOnboarding({ ...base, onboardingFlag: 'false', recentWorkoutCount: 4 })).toBe(false);
    expect(shouldRestoreLegacyOnboarding({ ...base, onboardingFlag: 'true', recentWorkoutCount: 4 })).toBe(false);
  });
});
