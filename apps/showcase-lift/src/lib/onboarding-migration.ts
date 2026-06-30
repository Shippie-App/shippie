interface LegacyOnboardingInput {
  onboardingFlag: string | null;
  hasOpenWorkout: boolean;
  recentWorkoutCount: number;
  customTemplateCount: number;
  customProgramCount: number;
}

export function shouldRestoreLegacyOnboarding(input: LegacyOnboardingInput): boolean {
  if (input.onboardingFlag !== null) return false;

  return (
    input.hasOpenWorkout ||
    input.recentWorkoutCount > 0 ||
    input.customTemplateCount > 0 ||
    input.customProgramCount > 0
  );
}
