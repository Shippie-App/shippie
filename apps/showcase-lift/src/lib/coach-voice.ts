/**
 * Coach voice family — deterministic, on-device, pure builders.
 *
 * DESIGN RULES (from plan §5, brand RESEARCH.md):
 *   - Honest, supportive, utilitarian. Never punitive, never macho.
 *   - Framed as TRAINING ASSISTANCE. Never medical advice.
 *   - Readiness is a BAND WORD only ('primed'/'ready'/'hold'/'caution'/'unknown').
 *     Raw health values (sleep hours, cycle phase, nutrition, caffeine) NEVER appear.
 *   - Gym-glanceable: each line is short.
 *   - PURE: no I/O, no Date.now(), no network, no randomness.
 *
 * Each builder returns a string (or null for optional cues) and is fully
 * testable with fixed inputs.
 */

import type { ReadinessBand } from '../utils/readiness.ts';
import type { LoadBand } from '../utils/training-load.ts';
import type { ProgressionRecommendation } from '../utils/progression.ts';

// ─── Shared signal shapes ────────────────────────────────────────────────────

export interface MorningBriefSignals {
  /** Readiness band word — ONLY abstract band, never raw score. */
  readinessBand: ReadinessBand | null;
  /** Today's prescription (modality + title). */
  todayModality: string | null;
  todayTitle: string | null;
  /** Week balance: sessions done vs planned. */
  sessionsDone: number;
  sessionsPlanned: number;
  /** Whether this is a deload week. */
  isDeloadWeek: boolean;
  /** True when the plan is balanced (load is in productive zone). */
  loadBalanced: boolean;
}

export interface WeekStats {
  sessionsDone: number;
  sessionsPlanned: number;
  /** Whether load is tracking within the productive band. */
  loadClean: boolean;
  /** Kg moved this week (strength tonnage). */
  kgMoved: number;
  /** Km of cardio this week (run+swim+ride). */
  kmCardio: number;
  /** Whether there is any recovery debt (high ACWR or readiness caution). */
  hasRecoveryDebt: boolean;
}

export interface ZoneCueSignals {
  /** Current zone (1–5). */
  zone: number;
  /** Target zone for this session. */
  targetZone: number;
}

export interface SetCueSignals {
  /** Exercise name — safe to include. */
  exerciseName: string;
  /** Number of reps logged in the set just done. */
  repsLogged: number;
  /** Target reps for this set. */
  targetReps: number;
  /** Weight used (number + unit). */
  weight: number;
  unit: string;
  /** Whether form looked good (user-reported RPE ≤ 8). */
  cleanReps: boolean;
}

// ─── buildMorningBrief ───────────────────────────────────────────────────────

/**
 * Build the Today coach-brief paragraph.
 * Returns a 2–4 sentence string framing: readiness band + today's prescription
 * + week balance note. Readiness is the band word only — no raw score, no
 * health specifics.
 */
export function buildMorningBrief(signals: MorningBriefSignals): string {
  const { readinessBand, todayModality, todayTitle, sessionsDone, sessionsPlanned, isDeloadWeek, loadBalanced } = signals;

  // Readiness lead sentence
  const readinessPart = buildReadinessSentence(readinessBand);

  // Today's session description
  const sessionPart = buildSessionSentence(todayModality, todayTitle);

  // Week balance note
  const weekPart = buildWeekSentence(sessionsDone, sessionsPlanned, isDeloadWeek, loadBalanced);

  return [readinessPart, sessionPart, weekPart].filter(Boolean).join(' ');
}

function buildReadinessSentence(band: ReadinessBand | null): string {
  switch (band) {
    case 'primed':
      return "You're primed — good day to push the top set.";
    case 'ready':
      return "You're well recovered and ready to train.";
    case 'hold':
      return "Recovered enough — run the plan, skip the extras.";
    case 'caution':
      return "Recovery signals are mixed — keep it quality over intensity today.";
    case 'unknown':
    default:
      return "Ready to train.";
  }
}

function buildSessionSentence(modality: string | null, title: string | null): string {
  if (!modality && !title) return "No session planned — start whatever feels right.";
  const name = title ?? modality ?? 'session';
  switch (modality) {
    case 'lift':
      return `${name} is on the card.`;
    case 'run':
      return `${name} is on the card — keep it conversational unless the plan says otherwise.`;
    case 'swim':
      return `${name} is on the card — steady effort, focus on feel.`;
    case 'ride':
      return `${name} is on the card — mostly aerobic base today.`;
    case 'mobility':
      return `${name} is on the card — 20–30 min of movement keeps things balanced.`;
    default:
      return `${name} is on the card.`;
  }
}

function buildWeekSentence(done: number, planned: number, isDeload: boolean, loadBalanced: boolean): string {
  if (isDeload) {
    return "It's a deload week — lighter loads, sharper technique.";
  }
  const remaining = Math.max(0, planned - done);
  if (done === 0 && planned > 0) {
    return `${planned} sessions in the plan — let's get the first one in.`;
  }
  if (remaining === 0) {
    return "Week's sessions are done — good work.";
  }
  if (loadBalanced) {
    return `${done} of ${planned} sessions done — load is tracking clean.`;
  }
  return `${done} of ${planned} sessions done.`;
}

// ─── buildNightlyRecap ───────────────────────────────────────────────────────

/**
 * Build the Progress screen recap line.
 * Returns a short sentence summarising the week (sessions + load health).
 * Never exposes raw health values.
 */
export function buildNightlyRecap(stats: WeekStats): string {
  const { sessionsDone, sessionsPlanned, loadClean, hasRecoveryDebt } = stats;
  const remaining = Math.max(0, sessionsPlanned - sessionsDone);

  if (sessionsDone === 0) {
    return "No sessions logged yet this week — first one sets the tone.";
  }

  const sessionPart =
    remaining === 0
      ? "All sessions done this week."
      : `${sessionsDone === 1 ? 'One session' : `${sessionsDone} sessions`} done, ${remaining} to go.`;

  if (hasRecoveryDebt) {
    return `${sessionPart} Load is elevated — a lighter day would help.`;
  }
  if (loadClean) {
    return `${sessionPart} Load is tracking clean — no recovery debt.`;
  }
  return `${sessionPart} Keep the rhythm going.`;
}

// ─── buildZoneCue ────────────────────────────────────────────────────────────

/**
 * Build the cardio zone nudge.
 * Returns a practical one-line cue or null when already on target.
 */
export function buildZoneCue(signals: ZoneCueSignals): string | null {
  const { zone, targetZone } = signals;
  if (zone === targetZone) return null;

  if (zone > targetZone) {
    const delta = zone - targetZone;
    if (delta >= 2) {
      return `Too high — back off, find a pace you can hold a conversation.`;
    }
    return `Ease back slightly — you're a zone above target.`;
  }

  // zone < targetZone
  const delta = targetZone - zone;
  if (delta >= 2) {
    return `Push up — target is Zone ${targetZone}, pick up the pace.`;
  }
  return `Nudge the pace — you're just below target zone.`;
}

// ─── buildSetCue ─────────────────────────────────────────────────────────────

/**
 * Build the between-set lift cue.
 * Returns a short, practical coaching line.
 */
export function buildSetCue(signals: SetCueSignals): string {
  const { exerciseName, repsLogged, targetReps, weight, unit, cleanReps } = signals;

  if (!cleanReps) {
    // Didn't hit target or form struggled
    if (repsLogged < targetReps) {
      return `${repsLogged} of ${targetReps} reps at ${weight}${unit} — hold here until you can hit the full target cleanly.`;
    }
    return `Hit the reps — check your form on the next set before adding weight.`;
  }

  if (repsLogged >= targetReps) {
    return `Clean ${repsLogged} reps at ${weight}${unit} — ${exerciseName} is on track.`;
  }

  return `${repsLogged} reps at ${weight}${unit} — stay patient, the reps will come.`;
}

// ─── buildSetCoachAdvice ─────────────────────────────────────────────────────

export type SetCoachReasonCode =
  | 'advance' | 'hold' | 'repeat' | 'reduce' | 'deload' | 'first-set' | 'no-history';

export interface SetCoachInput {
  exercise: { name: string; increment: number; unit: string };
  targetSets: number;
  targetReps: number;
  /** Working sets logged for THIS exercise this session (incl. the just-logged one). */
  completedSets: { weight: number; reps: number }[];
  /** The set the user just saved, if this advice is a reaction to a save. */
  justLoggedSet: { weight: number; reps: number } | null;
  /** Optional pre-computed progression recommendation (advance/hold/deload/repeat). */
  progression?: ProgressionRecommendation;
  readinessBand: ReadinessBand;
  /** Working sets from the most recent previous session for this exercise. */
  previousSessionSets: { weight: number; reps: number }[];
  currentWeight: number;
  currentReps: number;
}

export interface SetCoachAdvice {
  headline: string;
  explanation: string;
  nextWeight: number;
  nextReps: number;
  confidence: 'high' | 'medium' | 'low';
  reasonCode: SetCoachReasonCode;
}

/**
 * One-to-one set advice — deterministic, honest, gym-glanceable. Reacts to the
 * just-logged set and seeds the next set. Reuses the progression recommendation
 * when supplied; never references raw health values (readiness is a band word).
 *
 * Precedence: no-history/first-set → missed reps (deload/reduce/hold, NEVER
 * advance) → hit target (deload → low-readiness hold → repeat → advance → on-track hold).
 */
export function buildSetCoachAdvice(input: SetCoachInput): SetCoachAdvice {
  const { exercise, targetReps, targetSets, completedSets, justLoggedSet, progression, readinessBand,
    previousSessionSets, currentWeight, currentReps } = input;
  const { increment, unit } = exercise;
  const setNo = completedSets.length; // the set just logged is the Nth
  const ref = justLoggedSet ? ` Set ${setNo} was ${justLoggedSet.reps} reps.` : '';

  // 1. Nothing logged yet this session.
  if (!justLoggedSet && completedSets.length === 0) {
    if (previousSessionSets.length === 0) {
      return {
        headline: 'Find your working weight',
        explanation: 'Log this session to find your working weight — there is no history yet.',
        nextWeight: currentWeight, nextReps: currentReps, confidence: 'low', reasonCode: 'no-history',
      };
    }
    return {
      headline: 'Pick up where you left off',
      explanation: `Start around ${currentWeight}${unit} — that's where you worked last session.`,
      nextWeight: currentWeight, nextReps: currentReps, confidence: 'medium', reasonCode: 'first-set',
    };
  }

  // 2. The just-logged set missed the rep target — never advance.
  if (justLoggedSet && justLoggedSet.reps < targetReps) {
    if (progression?.action === 'deload') {
      return {
        headline: 'Deload today', explanation: `${progression.reason}${ref}`.trim(),
        nextWeight: progression.nextWeight, nextReps: targetReps, confidence: 'high', reasonCode: 'deload',
      };
    }
    const shortfall = targetReps - justLoggedSet.reps;
    if (shortfall >= 3) {
      const nextWeight = Math.max(0, currentWeight - increment);
      return {
        headline: `Drop to ${nextWeight}${unit}`,
        explanation: `Set ${setNo} was ${justLoggedSet.reps} against a ${targetReps} target — bring the reps back, then build again.`,
        nextWeight, nextReps: targetReps, confidence: 'medium', reasonCode: 'reduce',
      };
    }
    return {
      headline: `Hold ${currentWeight}${unit}`,
      explanation: `Set ${setNo} was ${justLoggedSet.reps} reps against a ${targetReps} target — stay here until it's clean.`,
      nextWeight: currentWeight, nextReps: targetReps, confidence: 'medium', reasonCode: 'hold',
    };
  }

  // 3. Hit the target (or evaluating a clean state).
  if (progression?.action === 'deload') {
    return {
      headline: 'Deload today', explanation: `${progression.reason}${ref}`.trim(),
      nextWeight: progression.nextWeight, nextReps: targetReps, confidence: 'high', reasonCode: 'deload',
    };
  }
  if (readinessBand === 'hold' || readinessBand === 'caution') {
    return {
      headline: 'Keep the weight',
      explanation: `Make the reps clean today.${ref}`,
      nextWeight: currentWeight, nextReps: targetReps, confidence: 'medium', reasonCode: 'hold',
    };
  }
  if (progression?.action === 'repeat') {
    return {
      headline: `Repeat ${currentWeight}${unit} next`,
      explanation: `${progression.reason}${ref}`.trim(),
      nextWeight: progression.nextWeight || currentWeight, nextReps: targetReps, confidence: 'medium', reasonCode: 'repeat',
    };
  }
  const allSetsDone = completedSets.length >= targetSets && targetSets > 0;
  const allClean = completedSets.length > 0 && completedSets.every((s) => s.reps >= targetReps);
  if (allSetsDone && allClean) {
    const nextWeight = currentWeight + increment;
    return {
      headline: `Add ${increment}${unit} next time`,
      explanation: `You hit every set clean at ${currentWeight}${unit} — earn the jump.${ref}`,
      nextWeight, nextReps: targetReps, confidence: 'high', reasonCode: 'advance',
    };
  }
  const setsLeft = Math.max(0, targetSets - completedSets.length);
  return {
    headline: 'On track',
    explanation: setsLeft > 0
      ? `${setsLeft} set${setsLeft === 1 ? '' : 's'} to go at ${currentWeight}${unit}.${ref}`
      : `Solid work at ${currentWeight}${unit}.${ref}`,
    nextWeight: currentWeight, nextReps: targetReps, confidence: 'medium', reasonCode: 'hold',
  };
}
