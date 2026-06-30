/**
 * Deload decision logic for the training plan engine.
 *
 * shouldDeload answers: "should the upcoming week be a deload?"
 *
 * Two triggers — scheduled cadence has priority:
 *   1. Scheduled  — weekNumber is a multiple of scheduleEveryNWeeks (default 4).
 *   2. Fatigue    — StrainResult recommends deload AND the result is honest
 *                   (i.e., there is enough data to trust the flag).
 *
 * weekNumber is 1-based. Week 0 is never a deload.
 */

import type { StrainResult } from '../utils/strain.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DeloadDecision {
  deload: boolean;
  reason: 'scheduled' | 'fatigue' | 'none';
  weekNumber: number;
}

// ---------------------------------------------------------------------------
// shouldDeload
// ---------------------------------------------------------------------------

/**
 * Determines whether the given week should be a deload week.
 *
 * @param weekNumber        1-based week number within the training block.
 * @param strainResult      Output of evaluateStrain(), or null if unavailable.
 * @param scheduleEveryNWeeks  Cadence for mandatory deload weeks (default 4).
 */
export function shouldDeload(
  weekNumber: number,
  strainResult: StrainResult | null,
  scheduleEveryNWeeks: number = 4,
): DeloadDecision {
  // Week 0 is never a deload — it marks the very start of a block.
  if (weekNumber === 0) {
    return { deload: false, reason: 'none', weekNumber };
  }

  // Scheduled deload takes priority (week 4, 8, 12 … with default cadence).
  if (weekNumber % scheduleEveryNWeeks === 0) {
    return { deload: true, reason: 'scheduled', weekNumber };
  }

  // Fatigue-driven deload — only when the strain result is trustworthy.
  if (strainResult?.recommendDeload === true && strainResult?.honest === true) {
    return { deload: true, reason: 'fatigue', weekNumber };
  }

  return { deload: false, reason: 'none', weekNumber };
}
