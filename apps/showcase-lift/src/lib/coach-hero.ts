/**
 * Coach-hero selector — pure, tested, no React.
 *
 * Takes ALREADY-COMPUTED deterministic outputs (readiness, adaptation,
 * prescription, session flags) and assembles a single view-model for the
 * Today coach-led hero card.
 *
 * DESIGN RULES:
 *   - Selects / forwards existing strings only. Never invents new advice.
 *   - Pure: no I/O, no Date.now(), no network, no side effects.
 *   - All coaching text originates from engine/ or utils/ — not this file.
 */

import type { ReadinessResult, ReadinessBand } from '../utils/readiness.ts';
import type { AdaptationState } from '../state/lift-state.tsx';
import type { PlanDayPrescription, AdaptationResult } from '../engine/types.ts';
import type { Modality } from '../engine/types.ts';

// ─── Public types ─────────────────────────────────────────────────────────────

export interface CoachHeroInputs {
  readiness: ReadinessResult;
  adaptation: AdaptationState | null;
  prescription: PlanDayPrescription | null;
  isSessionActive: boolean;
  sessionMinimized: boolean;
  todaySessionCompleted: boolean;
  sessionLengthMinutes: number;
}

/** Adaptation forwarded into the view-model (no plan payloads). */
export interface CoachHeroAdaptation {
  /** Display headline — forwarded from AdaptationResult.headline or .reason. */
  headline: string;
  /** Plain-language reason paragraph. */
  reason: string;
  /** Before → after labels, if the engine produced them. */
  before: string | null | undefined;
  now: string | null | undefined;
  /** Machine-readable why stats for the why-card. */
  why: AdaptationResult['why'];
}

/** Prescription forwarded into the view-model. */
export interface CoachHeroPrescription {
  title: string;
  detail: string;
  modality: Modality;
  /** Derived from targetDurationS or falls back to sessionLengthMinutes. */
  durationMin: number;
  templateId: string | null | undefined;
}

export type CoachHeroActionKind = 'start' | 'continue' | 'completed' | 'choose';

export interface CoachHeroAction {
  label: string;
  kind: CoachHeroActionKind;
}

/** The full view-model for the CoachHero component. */
export interface CoachHeroViewModel {
  readinessBand: ReadinessBand;
  readinessScore: number | null;
  /**
   * Primary headline:
   *   - When adaptation is active → adaptation.result.headline (or reason as fallback)
   *   - Otherwise → readiness.headline (the engine's one-liner for today)
   */
  headline: string;
  /** Inline adaptation to accept/dismiss — null when no adaptation. */
  adaptation: CoachHeroAdaptation | null;
  /** Today's prescription summary — null on rest or free-choice days. */
  prescription: CoachHeroPrescription | null;
  /** Single CTA — the one next action for the athlete right now. */
  action: CoachHeroAction;
}

// ─── Selector ────────────────────────────────────────────────────────────────

/**
 * Assemble a CoachHeroViewModel from already-computed deterministic signals.
 * Call this inside a useMemo; the result is stable given stable inputs.
 */
export function buildCoachHero(inputs: CoachHeroInputs): CoachHeroViewModel {
  const {
    readiness,
    adaptation,
    prescription,
    isSessionActive,
    todaySessionCompleted,
    sessionLengthMinutes,
  } = inputs;

  // ── Headline (selected, never authored) ──────────────────────────────────
  // When adapting, the adaptation card headline IS the coach voice for today.
  // Otherwise the readiness headline is the morning read.
  const headline: string = adaptation
    ? (adaptation.result.headline ?? adaptation.result.reason)
    : readiness.headline;

  // ── Adaptation view-model ────────────────────────────────────────────────
  const adaptationVM: CoachHeroAdaptation | null = adaptation
    ? {
        headline: adaptation.result.headline ?? adaptation.result.reason,
        reason: adaptation.result.reason,
        before: adaptation.result.before,
        now: adaptation.result.now,
        why: adaptation.result.why,
      }
    : null;

  // ── Prescription view-model ──────────────────────────────────────────────
  const prescVM: CoachHeroPrescription | null = prescription
    ? {
        title: prescription.title,
        detail: prescription.detail,
        modality: prescription.modality,
        durationMin: prescription.targetDurationS
          ? Math.max(1, Math.round(prescription.targetDurationS / 60))
          : sessionLengthMinutes,
        templateId: prescription.templateId,
      }
    : null;

  // ── Action (single CTA) ──────────────────────────────────────────────────
  // Priority: active session > completed > has-prescription > no-prescription
  const action: CoachHeroAction = isSessionActive
    ? { label: 'Continue session →', kind: 'continue' }
    : todaySessionCompleted
      ? { label: 'Session logged ✓', kind: 'completed' }
      : prescription
        ? { label: "Start today's session →", kind: 'start' }
        : { label: 'Choose a session →', kind: 'choose' };

  return {
    readinessBand: readiness.band,
    readinessScore: readiness.score,
    headline,
    adaptation: adaptationVM,
    prescription: prescVM,
    action,
  };
}
