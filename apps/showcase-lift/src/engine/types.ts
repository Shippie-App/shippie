/**
 * Frozen contract for the deterministic on-device PT engine.
 *
 * These types are the boundary between the engine (src/engine/*, pure logic)
 * and everything that consumes a plan: the screens, the coach voice, the daily
 * batch. The engine writes plans into the EXISTING programs/program_weeks/
 * program_sessions document tables (see implementation plan §2 C6); these types
 * are the in-memory shape the engine produces and the UI renders.
 *
 * No LLM ever produces these — they are computed deterministically. The AI
 * layer only rephrases the `reason`/copy fields into natural language.
 */

/** Every trackable activity. Strength is `lift`; the rest are cardio/mobility. */
export type Modality = 'lift' | 'run' | 'swim' | 'ride' | 'mobility' | 'walk';

/** The user's training goal — picked in onboarding, drives block selection. */
export type Goal = 'muscle' | 'strength' | 'endurance' | 'fitness';

/** Cardio intensity zone (Z1 recovery … Z5 max). */
export type Zone = 1 | 2 | 3 | 4 | 5;

/** Strength-session focus used by the PT layer to build concrete templates. */
export type LiftSessionFocus =
  | 'upper'
  | 'lower'
  | 'full'
  | 'squat-bench-row'
  | 'deadlift-press-pull';

/**
 * What the coach prescribes for a single day. Lift days carry a templateId;
 * cardio days carry distance/duration/zone targets. `hardDay` is the ordinal
 * flag used for load sequencing (no two hard days adjacent) — NOT a calibrated
 * TRIMP score (see plan §3 v1 bound).
 */
export interface PlanDayPrescription {
  modality: Modality;
  /** Short title, e.g. "Lower body · Strength" or "Zone 2 run". */
  title: string;
  /** Detail line, e.g. "Squat +2.5 kg · RDL · Leg press" or "Easy · 5 km". */
  detail: string;
  /** True for heavy/intense days; used for hard/easy sequencing. */
  hardDay: boolean;
  /** True on deload weeks. */
  isDeload: boolean;
  /** Prescribed load as a fraction of normal (1 = full, <1 = deload/back-off). */
  loadPct: number;
  /** Lift only — the template to start. */
  templateId?: string | null;
  /** Lift only — movement-pattern focus used for template generation. */
  liftFocus?: LiftSessionFocus | null;
  /** Cardio only — target distance in metres. */
  targetDistanceM?: number | null;
  /** Cardio only — target duration in seconds. */
  targetDurationS?: number | null;
  /** Cardio only — prescribed intensity zone. */
  targetZone?: Zone | null;
}

/** One day within a plan week. `prescription === null` = rest day. */
export interface PlanDay {
  /** 0–6 within the week (Mon=0). */
  dayIndex: number;
  /** ISO date if the plan is calendar-anchored. */
  date?: string | null;
  prescription: PlanDayPrescription | null;
  /** Set once the user logs a matching session. */
  completedSessionId?: string | null;
}

/** One week of the block. */
export interface PlanWeek {
  /** 0-based week within the block. */
  weekIndex: number;
  /** Display label, e.g. "Week 3". */
  label: string;
  isDeload: boolean;
  /** Optional calendar range, e.g. "Jun 23–29". */
  dateFrom?: string | null;
  dateTo?: string | null;
  days: PlanDay[];
}

/** A full multi-week training block — the engine's top-level output. */
export interface TrainingPlan {
  id: string;
  goal: Goal;
  /** e.g. "Hypertrophy + base". */
  name: string;
  blockLengthWeeks: number;
  daysPerWeek: number;
  /** Which sports the user opted into. */
  sports: Modality[];
  weeks: PlanWeek[];
  createdAt: string;
}

/** Inputs the user provides in onboarding. */
export interface PlanRequest {
  goal: Goal;
  daysPerWeek: number;
  /** Desired workout length from onboarding, used for lift and mixed-session planning. */
  sessionLengthMinutes?: number | null;
  sports: Modality[];
  /** Calendar anchor (first Monday) if dates are wanted. */
  startDate?: string | null;
  /** Stamp for createdAt (injected — engine never reads the clock). */
  now: string;
}

/** The three reversible adaptation actions (plan §3 v1 bound). */
export type AdaptationAction = 'ease' | 'shift' | 'deload' | 'none';

/**
 * The result of the daily adaptation pass over a plan snapshot. Reversible:
 * "keep my original" restores the pre-adaptation plan.
 */
export interface AdaptationResult {
  action: AdaptationAction;
  /** Plain-language reason (rephrasable by the AI voice layer). */
  reason: string;
  /** Headline for the adaptation card, e.g. "I eased Friday's swim." */
  headline?: string;
  /** Before → after change, e.g. "Threshold 2,000m" → "Easy 1,200m". */
  before?: string | null;
  now?: string | null;
  /** Machine-readable "why" for the card's stat row. */
  why: {
    sevenDayLoadPct?: number | null;
    readiness?: number | null;
    deloadNote?: string | null;
  };
  /** The week/day the change touched (for applying/reverting). */
  weekIndex?: number;
  dayIndex?: number;
}

/** Signals fed to the adaptation pass (abstract, on-device). */
export interface AdaptationContext {
  readiness: number | null;
  /** Combined 7-day load change vs prior week, as a fraction (0.18 = +18%). */
  sevenDayLoadDelta: number | null;
  /** Day indices (this week) the user missed. */
  missedDayIndices: number[];
  now: string;
}
