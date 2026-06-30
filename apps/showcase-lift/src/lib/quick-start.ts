/**
 * Value-first first-run helpers.
 *
 * The hosted first run leads with value, not setup: a brand-new user can log
 * their first set without answering the six coach-onboarding questions. These
 * pure helpers back that "Start a quick lift" path — picking a sensible default
 * movement and the minimal default profile used when setup is skipped.
 */
import type { Exercise } from '../db/schema.ts';
import type { LiftUserProfile } from './training-profile.ts';

/**
 * Minimal default profile applied when the user starts without answering the
 * coach questions (quick lift / log-from-memory / skip). Mirrors the historical
 * "Skip setup" defaults so the post-state is identical and fully reversible
 * (You → Rebuild my plan re-opens the value-first launch screen).
 */
export const DEFAULT_QUICK_PROFILE: LiftUserProfile = {
  name: 'Athlete',
  goal: 'strength',
  daysPerWeek: 3,
  sessionLengthMinutes: 45,
  sports: ['lift'],
  equipment: 'full-gym',
  experienceLevel: 'returning',
  coachingStyle: 'direct',
  constraints: [],
  exercisePreferences: [],
  strengthProfile: { strongestPatterns: [], weakestPatterns: [], benchmarks: [], targets: [] },
};

/**
 * Pick the movement a quick lift opens with. Prefers a barbell squat (the
 * canonical first compound in the seed library), then any squat-pattern lift,
 * then the first available exercise. Returns null only when the library is
 * empty (callers fall back to the sport chooser).
 */
export function pickQuickStartExercise(exercises: readonly Exercise[]): Exercise | null {
  if (exercises.length === 0) return null;
  const barbellSquat = exercises.find(
    (ex) => ex.movement_pattern === 'squat' && ex.equipment === 'barbell',
  );
  if (barbellSquat) return barbellSquat;
  const anySquat = exercises.find((ex) => ex.movement_pattern === 'squat');
  if (anySquat) return anySquat;
  return exercises[0] ?? null;
}
