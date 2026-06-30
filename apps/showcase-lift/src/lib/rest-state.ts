/**
 * restState — pure helper for classifying the current rest phase.
 *
 * PURE: no I/O, no side effects, no Date.now(). Takes timer state, returns
 * a phase string. Used by RestTimer.tsx to render the correct affordance.
 */

export type RestPhase = 'idle' | 'resting' | 'paused' | 'ready';

export interface RestStateInputs {
  remaining: number;
  target: number;
  running: boolean;
}

/**
 * Classify the current rest timer phase:
 *   idle    — never started (remaining === target, not running)
 *   resting — countdown active (running === true and remaining > 0)
 *   paused  — user paused mid-count (not running, 0 < remaining < target)
 *   ready   — countdown finished (remaining === 0)
 */
export function restState({ remaining, target, running }: RestStateInputs): RestPhase {
  if (remaining === 0) return 'ready';
  if (running) return 'resting';
  if (remaining < target) return 'paused';
  return 'idle';
}
