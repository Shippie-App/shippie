/**
 * Pure helper: assemble CoachSignals from already-available on-device data.
 * No I/O. All temporal context is passed in.
 */
import type { ReadinessBand } from '../utils/readiness.ts';
import type { LoadBand } from '../utils/training-load.ts';
import type { ProgressionRecommendation } from '../utils/progression.ts';
import type { CoachSignals } from './coach-note.ts';

export interface CoachSignalInputs {
  readinessBand: ReadinessBand | null;
  loadBand: LoadBand | null;
  recommendDeload: boolean;
  progression: ProgressionRecommendation | null;
  lastScheme: { sets: number; reps: number; weight: number; unit: string } | null;
}

export function assembleCoachSignals(inputs: CoachSignalInputs): CoachSignals {
  return {
    readinessBand: inputs.readinessBand,
    loadBand: inputs.loadBand,
    recommendDeload: inputs.recommendDeload,
    progression: inputs.progression,
    lastScheme: inputs.lastScheme,
  };
}
