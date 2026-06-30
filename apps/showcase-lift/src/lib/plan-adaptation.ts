/**
 * plan-adaptation.ts — Pure helper that wraps the engine's adaptPlan.
 *
 * Key invariant: adaptPlan mutates its argument in-place. We clone the plan
 * before calling it so the caller always has:
 *   - originalPlan  — unchanged snapshot (for "Keep my original" revert)
 *   - adaptedPlan   — the mutated clone (for "Sounds right" persist)
 *   - result        — the AdaptationResult describing what changed
 *
 * This module is purely functional: inject `now`, signals, and plan;
 * get back the triple. No DB access, no side effects.
 */

import { adaptPlan } from '../engine/adaptation.ts';
import type {
  TrainingPlan,
  AdaptationResult,
  AdaptationContext,
} from '../engine/types.ts';
import type { ReadinessResult } from '../utils/readiness.ts';

export interface PlanAdaptationInput {
  /** The current live plan (will be cloned; NOT mutated). */
  plan: TrainingPlan;
  /** Today's readiness verdict (from scoreReadiness). */
  readiness: ReadinessResult;
  /**
   * 7-day acute load delta as a fraction vs prior 7 days.
   * 0.18 = +18%. Null when insufficient history.
   */
  sevenDayLoadDelta: number | null;
  /**
   * Day indices (this week) where the user had a scheduled session but
   * did not complete one. Empty array = no missed sessions.
   */
  missedDayIndices: number[];
  /** ISO timestamp for "now" — injected so the function stays pure/testable. */
  now: string;
}

export interface PlanAdaptationOutput {
  /** What the engine decided to change (action 'none' = no change). */
  result: AdaptationResult;
  /**
   * The mutated plan clone — ready to persist if the user accepts.
   * Guaranteed not to share object references with originalPlan.
   */
  adaptedPlan: TrainingPlan;
  /**
   * Deep clone of the plan BEFORE adaptation.
   * Restoring to this snapshot is "Keep my original".
   */
  originalPlan: TrainingPlan;
}

/**
 * Run the daily adaptation pass over the given plan.
 *
 * Clones the plan before handing it to adaptPlan, so the original is
 * preserved for revert. Returns all three artefacts.
 */
export function computeTodaysAdaptation(
  input: PlanAdaptationInput,
): PlanAdaptationOutput {
  const { plan, readiness, sevenDayLoadDelta, missedDayIndices, now } = input;

  // Deep-clone the original so we keep a clean reference.
  const originalPlan: TrainingPlan = structuredClone(plan);

  // Clone again for adaptation — adaptPlan mutates this one.
  const adaptedPlan: TrainingPlan = structuredClone(plan);

  // Build the AdaptationContext from the injected signals.
  const context: AdaptationContext = {
    readiness: readiness.score,
    sevenDayLoadDelta,
    missedDayIndices,
    now,
  };

  // adaptPlan mutates adaptedPlan in-place and returns the result.
  const result = adaptPlan(context, adaptedPlan);

  return { result, adaptedPlan, originalPlan };
}
