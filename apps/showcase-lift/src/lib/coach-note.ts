/**
 * Coach note — deterministic, offline, on-device "session read".
 *
 * Takes ALREADY-computed signals (progression recommendation, readiness band,
 * training-load band) and synthesises a short, honest training-assistance
 * line + an optional next-set suggestion.
 *
 * DESIGN RULES (from REVAMP-PLAN.md §5 A1 + RESEARCH.md brand):
 *   - Honest, supportive, utilitarian. Never punitive, never macho.
 *   - Framed as TRAINING ASSISTANCE. Never medical advice.
 *   - Readiness is surfaced as a band word only ("ready"/"hold"/"caution"…)
 *     — no sleep hours, cycle phase, nutrition specifics, caffeine, etc.
 *   - Gym-glanceable: each line is short.
 *   - PURE: no I/O, no Date.now(), no network.
 */

import type { ProgressionRecommendation } from '../utils/progression.ts';
import type { ReadinessBand } from '../utils/readiness.ts';
import type { LoadBand } from '../utils/training-load.ts';

export type { ProgressionRecommendation, ReadinessBand, LoadBand };

export interface CoachSignals {
  /** Null when the lifter has no history on this exercise. */
  progression: ProgressionRecommendation | null;
  /** Null when no recovery signals have been received. */
  readinessBand: ReadinessBand | null;
  /** Null when there's insufficient training history for the ACWR ratio. */
  loadBand: LoadBand | null;
  /** True when strain or training-load logic recommends a deload week. */
  recommendDeload: boolean;
  /** Most recent logged set — used to suggest a concrete next-set line. */
  lastScheme?: { sets: number; reps: number; weight: number; unit: string } | null;
}

export interface CoachNote {
  /** One honest line summarising today's training state. */
  read: string;
  /** Optional suggested next-set line — null when there's no basis for one. */
  nextSet: string | null;
  tone: 'go' | 'steady' | 'caution';
}

/**
 * Synthesise a coach note from the provided signals.
 *
 * Priority (highest first):
 *   1. Caution path — deload recommended, or load overreaching, or readiness caution.
 *   2. Go path — readiness primed/ready AND progression action is advance.
 *   3. Steady path — mixed signals (hold/repeat/deload-action without explicit flag).
 *   4. Unknown fallback — not enough signal to say anything meaningful.
 */
export function buildCoachNote(signals: CoachSignals): CoachNote {
  const { progression, readinessBand, loadBand, recommendDeload, lastScheme } = signals;

  // --- Caution path ---
  if (
    recommendDeload ||
    loadBand === 'overreaching' ||
    readinessBand === 'caution'
  ) {
    return {
      read: "Load's been climbing — hold or trim a set today.",
      nextSet: lastScheme
        ? `Try ${lastScheme.sets}×${lastScheme.reps} at ${lastScheme.weight}${lastScheme.unit} and leave a rep in the tank.`
        : null,
      tone: 'caution',
    };
  }

  // --- Go path ---
  if (
    (readinessBand === 'primed' || readinessBand === 'ready') &&
    progression?.action === 'advance'
  ) {
    const nextSetLine = progression.nextWeight > 0 && lastScheme
      ? `Next set: ${lastScheme.sets}×${lastScheme.reps} at ${progression.nextWeight}${lastScheme.unit}.`
      : progression.nextWeight > 0 && lastScheme === undefined
      ? null
      : null;

    return {
      read:
        readinessBand === 'primed'
          ? "Readiness is primed — good day to push the top set."
          : "Feeling ready — run the plan and go for the increase.",
      nextSet: nextSetLine,
      tone: 'go',
    };
  }

  // --- Steady path (hold/repeat, or mixed primed+hold, etc.) ---
  const hasAnySignal =
    progression !== null || readinessBand !== null || loadBand !== null;

  if (hasAnySignal) {
    // Build a context-aware steady line.
    const read = buildSteadyRead(signals);
    const nextSet =
      lastScheme && progression && progression.nextWeight > 0
        ? `${lastScheme.sets}×${lastScheme.reps} at ${progression.nextWeight}${lastScheme.unit}.`
        : null;
    return { read, nextSet, tone: 'steady' };
  }

  // --- Unknown fallback ---
  return {
    read: "Not enough recent signal — log a set and we'll read from there.",
    nextSet: null,
    tone: 'steady',
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function buildSteadyRead(signals: CoachSignals): string {
  const { progression, readinessBand, loadBand } = signals;

  if (progression?.action === 'deload') {
    return "Consolidation week — lighter load, focus on form.";
  }
  if (progression?.action === 'repeat') {
    return "Repeat last weight and hit clean reps before moving up.";
  }
  if (progression?.action === 'hold') {
    return "Stick to the plan — hit all prescribed reps before progressing.";
  }

  if (loadBand === 'detraining') {
    return "Volume's been low — room to build if you feel fresh.";
  }
  if (loadBand === 'maintaining') {
    return "Load is steady — run the session as planned.";
  }
  if (loadBand === 'productive') {
    return "Training load is in the productive zone — keep it consistent.";
  }

  if (readinessBand === 'hold') {
    return "Recovered enough to train — hit the numbers, skip the extras.";
  }
  if (readinessBand === 'ready') {
    return "Feeling ready — run the session as written.";
  }
  if (readinessBand === 'unknown') {
    return "No recovery signals yet — train to feel today.";
  }

  return "Log today's session and we'll have more to go on next time.";
}
