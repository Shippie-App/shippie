/**
 * Session-coach wiring — pure, deterministic glue between the live lift
 * session and the Wave-1 `buildSetCoachAdvice` voice.
 *
 * These helpers are deliberately I/O-free so the between-set behaviour
 * (assemble advice input → seed the next set → summarise what's been logged)
 * is unit-testable without a DOM or a database.
 *
 * Honesty rules carry over from coach-voice: readiness is a BAND WORD only,
 * advice is deterministic, and every number shown is a real logged value.
 */

import type { ReadinessBand } from '../utils/readiness.ts';
import type { ProgressionRecommendation } from '../utils/progression.ts';
import type { SetCoachAdvice, SetCoachInput } from './coach-voice.ts';

/** A logged set reduced to the two numbers the coach reasons over. */
export interface WorkingSetPair {
  weight: number;
  reps: number;
}

// ─── assembleSetCoachInput ────────────────────────────────────────────────────

/**
 * Build the `SetCoachInput` for `buildSetCoachAdvice` from live session state.
 *
 * `priorSets` are this exercise's *working* sets logged earlier this session
 * (the caller is responsible for filtering out warmups). The just-logged set
 * is appended to form `completedSets`, and `currentWeight`/`currentReps` are
 * keyed to the set just performed so advance/hold/reduce reason off the real
 * working load.
 */
export function assembleSetCoachInput(params: {
  exerciseName: string;
  increment: number;
  unit: string;
  targetSets: number;
  targetReps: number;
  priorSets: readonly WorkingSetPair[];
  justLoggedSet: WorkingSetPair;
  progression?: ProgressionRecommendation | null;
  readinessBand: ReadinessBand;
  previousSessionSets: readonly WorkingSetPair[];
}): SetCoachInput {
  const completedSets = [
    ...params.priorSets.map((s) => ({ weight: s.weight, reps: s.reps })),
    { weight: params.justLoggedSet.weight, reps: params.justLoggedSet.reps },
  ];
  return {
    exercise: { name: params.exerciseName, increment: params.increment, unit: params.unit },
    targetSets: params.targetSets,
    targetReps: params.targetReps,
    completedSets,
    justLoggedSet: { weight: params.justLoggedSet.weight, reps: params.justLoggedSet.reps },
    progression: params.progression ?? undefined,
    readinessBand: params.readinessBand,
    previousSessionSets: params.previousSessionSets.map((s) => ({ weight: s.weight, reps: s.reps })),
    currentWeight: params.justLoggedSet.weight,
    currentReps: params.justLoggedSet.reps,
  };
}

// ─── nextSetSeed ──────────────────────────────────────────────────────────────

/**
 * Derive the weight/reps to pre-fill the hero steppers for the next set from
 * the advice. Falls back to the current control values when the advice has no
 * usable number (e.g. a zero weight from a no-history state), so the steppers
 * never blank out.
 */
export function nextSetSeed(
  advice: SetCoachAdvice,
  current: WorkingSetPair,
): WorkingSetPair {
  return {
    weight: advice.nextWeight > 0 ? advice.nextWeight : current.weight,
    reps: advice.nextReps > 0 ? advice.nextReps : current.reps,
  };
}

// ─── summariseSetHistory ──────────────────────────────────────────────────────

export interface SetHistoryEntry {
  /** "Set 1", "Set 2"… */
  label: string;
  /** "60kg × 8" for a logged set, "pending" for an un-logged target slot. */
  detail: string;
  /** True for a real logged set, false for a pending placeholder. */
  done: boolean;
}

/**
 * Compact per-exercise set history for the live session: one entry per logged
 * working set, then a "pending" placeholder for each remaining target slot.
 * When there is no target, only the logged sets are shown.
 */
export function summariseSetHistory(input: {
  sets: readonly WorkingSetPair[];
  targetSets: number;
  unit: string;
}): SetHistoryEntry[] {
  const { sets, targetSets, unit } = input;
  const entries: SetHistoryEntry[] = sets.map((s, i) => ({
    label: `Set ${i + 1}`,
    detail: `${fmt(s.weight)}${unit} × ${s.reps}`,
    done: true,
  }));
  for (let i = sets.length; i < targetSets; i++) {
    entries.push({ label: `Set ${i + 1}`, detail: 'pending', done: false });
  }
  return entries;
}

// ─── summariseSessionProgress ─────────────────────────────────────────────────

/**
 * One short progress line for the session: which exercise, how many of its
 * target sets are done, and the running total of sets logged this session.
 */
export function summariseSessionProgress(input: {
  exerciseIndex: number;
  exerciseCount: number;
  setsDoneThisExercise: number;
  targetSetsThisExercise: number;
  totalSetsLogged: number;
}): string {
  const { exerciseIndex, exerciseCount, setsDoneThisExercise, targetSetsThisExercise, totalSetsLogged } = input;
  const movePart = `Move ${Math.min(exerciseIndex + 1, exerciseCount)} of ${exerciseCount}`;
  const setPart = targetSetsThisExercise > 0
    ? `${setsDoneThisExercise}/${targetSetsThisExercise} sets`
    : `${setsDoneThisExercise} set${setsDoneThisExercise === 1 ? '' : 's'}`;
  const totalPart = `${totalSetsLogged} logged this session`;
  return `${movePart} · ${setPart} · ${totalPart}`;
}

function fmt(w: number): string {
  if (Number.isInteger(w)) return String(w);
  return w.toFixed(2).replace(/\.?0+$/, '');
}
