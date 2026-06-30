/**
 * Load balance utilities for weekly training plan sequencing.
 *
 * computeDayLoad  – estimates load for a single PlanDay.
 * sequenceWeek    – reorders a week of days so no two hard days are adjacent.
 *
 * Tonnage figures are placeholder estimates (loadPct × 5000 kg); once real
 * set-by-set data is available, swap in evaluateStrain tonnage from strain.ts.
 */

import type { PlanDay } from './types.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DayLoad {
  /** Tonnage estimate (loadPct × 5 000 kg — placeholder, not calibrated). */
  strengthLoad: number;
  /** Cardio load: (targetDurationS / 60) × zone weight. */
  cardioLoad: number;
  totalLoad: number;
  hardDay: boolean;
}

// ---------------------------------------------------------------------------
// Zone weights (Z1 recovery … Z5 max)
// ---------------------------------------------------------------------------

const ZONE_WEIGHT: Record<number, number> = {
  1: 0.5,
  2: 1.0,
  3: 1.5,
  4: 2.0,
  5: 2.5,
};

// ---------------------------------------------------------------------------
// computeDayLoad
// ---------------------------------------------------------------------------

/**
 * Estimates the training load for a single plan day.
 *
 * - Lift days:   strengthLoad = prescription.loadPct × 5 000 (tonnage estimate).
 * - Cardio days: cardioLoad   = (targetDurationS / 60) × zoneWeight.
 * - Rest days (prescription === null): all zeros, hardDay = false.
 */
export function computeDayLoad(day: PlanDay): DayLoad {
  const p = day.prescription;

  if (p === null) {
    return { strengthLoad: 0, cardioLoad: 0, totalLoad: 0, hardDay: false };
  }

  const TONNAGE_ESTIMATE = 5_000; // placeholder — replace with real set data

  if (p.modality === 'lift') {
    const strengthLoad = p.loadPct * TONNAGE_ESTIMATE;
    return {
      strengthLoad,
      cardioLoad: 0,
      totalLoad: strengthLoad,
      hardDay: p.hardDay,
    };
  }

  // Cardio modalities: run | swim | ride | walk | mobility
  const durationMin = (p.targetDurationS ?? 0) / 60;
  const zone = p.targetZone ?? 1;
  const weight = ZONE_WEIGHT[zone] ?? 1.0;
  const cardioLoad = durationMin * weight;

  return {
    strengthLoad: 0,
    cardioLoad,
    totalLoad: cardioLoad,
    hardDay: p.hardDay,
  };
}

// ---------------------------------------------------------------------------
// sequenceWeek
// ---------------------------------------------------------------------------

/**
 * Reorders a week of PlanDays so that no two hard days are adjacent.
 *
 * Algorithm:
 *   1. Partition days into hard (hardDay === true) and easy/rest buckets.
 *   2. Place hard days into even slots (0, 2, 4 …).
 *   3. Place easy/rest days into odd slots (1, 3, 5 …) then any remaining
 *      even slots after the hard days are exhausted.
 *   4. Update each day's dayIndex to match its new position.
 *
 * The function returns a new array; the input is not mutated.
 */
export function sequenceWeek(days: PlanDay[]): PlanDay[] {
  const hard: PlanDay[] = [];
  const easy: PlanDay[] = [];

  for (const day of days) {
    if (day.prescription?.hardDay === true) {
      hard.push(day);
    } else {
      easy.push(day);
    }
  }

  const total = days.length;
  const result: PlanDay[] = new Array(total);

  // Fill even slots with hard days first, then overflow into odd slots.
  const evenSlots: number[] = [];
  const oddSlots: number[] = [];
  for (let i = 0; i < total; i++) {
    if (i % 2 === 0) evenSlots.push(i);
    else oddSlots.push(i);
  }

  const hardSlots = evenSlots.slice(0, hard.length);
  // Any remaining even slots go to easy overflow
  const evenOverflow = evenSlots.slice(hard.length);
  const easySlots = [...oddSlots, ...evenOverflow];

  for (let i = 0; i < hard.length; i++) {
    const slot = hardSlots[i];
    const day = hard[i];
    if (slot !== undefined && day !== undefined) {
      result[slot] = { ...day, dayIndex: slot };
    }
  }

  for (let i = 0; i < easy.length; i++) {
    const slot = easySlots[i];
    const day = easy[i];
    if (slot !== undefined && day !== undefined) {
      result[slot] = { ...day, dayIndex: slot };
    }
  }

  return result;
}
