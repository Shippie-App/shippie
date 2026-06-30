/**
 * Lift progression targets for a single training day.
 *
 * Thin wrapper over the generic `recommendProgression` utility, mapping
 * workout history into the format the progression engine expects and
 * extracting day-level targets from plan metadata.
 */

import { recommendProgression } from '../utils/progression.ts';

interface WorkoutHistory {
  sets: readonly { weight: number; reps: number; completed_at: string }[];
  startedAt: string;
}

interface LiftTargets {
  recommendedWeight: number;
  targetSets: number;
  targetReps: number;
  action: 'advance' | 'hold' | 'deload' | 'repeat';
  reason: string;
}

const DEFAULT_SETS = 3;
const DEFAULT_REPS = 8;
const DEFAULT_INCREMENT = 2.5;

/**
 * Compute recommended weight and set/rep targets for a lift session.
 *
 * @param exerciseHistory - All logged sessions for this exercise, newest last.
 * @param planDay         - The plan prescription for today (may carry null targets).
 * @param now             - Current timestamp (caller-injected; never use argless new Date()).
 * @param increment       - Weight jump in kg; defaults to 2.5.
 */
export function getLiftDayTargets(
  exerciseHistory: WorkoutHistory[],
  planDay: { templateId?: string | null; targetSets?: number | null; targetReps?: number | null },
  now: Date,
  increment: number = DEFAULT_INCREMENT,
): LiftTargets {
  const targetSets = planDay.targetSets ?? DEFAULT_SETS;
  const targetReps = planDay.targetReps ?? DEFAULT_REPS;

  if (exerciseHistory.length === 0) {
    return {
      recommendedWeight: 0,
      targetSets,
      targetReps,
      action: 'hold',
      reason: 'No history yet — log a session to find your working weight.',
    };
  }

  // Most recent session is the last element (history ordered oldest → newest).
  const lastSession = exerciseHistory[exerciseHistory.length - 1];

  if (!lastSession) {
    return {
      recommendedWeight: 0,
      targetSets,
      targetReps,
      action: 'hold',
      reason: 'No history yet — log a session to find your working weight.',
    };
  }

  const daysSinceLast = computeDaysSince(lastSession.startedAt, now);

  const recommendation = recommendProgression({
    targetReps,
    targetSets,
    increment,
    lastSessionSets: lastSession.sets,
    daysSinceLast,
  });

  return {
    recommendedWeight: recommendation.nextWeight,
    targetSets,
    targetReps,
    action: recommendation.action,
    reason: recommendation.reason,
  };
}

/** Days elapsed between an ISO timestamp and `now`, floored to whole days. */
function computeDaysSince(isoTimestamp: string, now: Date): number {
  const then = new Date(isoTimestamp);
  const diffMs = now.getTime() - then.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}
