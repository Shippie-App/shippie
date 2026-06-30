/**
 * Cardio progression targets for a single training day.
 *
 * Implements a polarized model:
 *   - ≥70% of sessions should be Z1/Z2 (easy aerobic).
 *   - Weekly volume (total duration) ramps at most 10% per week.
 *   - Hard sessions (Z3+) are prescribed at 60% of the day's easy duration.
 *   - Single session cap: 3 hours (10 800 s).
 *
 * Pure and deterministic — no clock reads, no random values.
 */

import type { Zone } from './types.ts';

interface CardioSession {
  sport: string;
  distanceM: number;
  durationS: number;
  zone: Zone;
  completedAt: string;
}

interface CardioTargets {
  targetDistanceM: number | null;
  targetDurationS: number | null;
  targetZone: Zone;
  note: string;
}

/** Maximum duration for any single session (3 hours). */
const SESSION_CAP_S = 10_800;

/** Hard sessions (Z3+) are prescribed at this fraction of the easy target. */
const HARD_SESSION_FRACTION = 0.6;

/** Assumed cardio days per week when the actual schedule is unknown. */
const DEFAULT_CARDIO_DAYS = 3;

/**
 * Polarized weekly-volume progression: easy sessions ≥70% of the week.
 * Volume ramps ≤10% per week from `baseWeeklyVolume`.
 *
 * @param recentCardioSessions - Sessions for this sport (any recency), newest last.
 * @param sport                - Discriminator; only matching sessions inform distance scaling.
 * @param zone                 - Prescribed intensity zone for today.
 * @param weekNumber           - 1-based training week (week 1 = first week of the block).
 * @param baseWeeklyVolume     - Total weekly duration target in seconds; 0 = use defaults.
 */
export function getCardioDayTargets(
  recentCardioSessions: CardioSession[],
  sport: string,
  zone: Zone,
  weekNumber: number,
  baseWeeklyVolume: number,
): CardioTargets {
  const targetZone = zone;
  const isHardSession = zone >= 3;

  // --- Weekly volume ---
  const weeklyVolumeS = resolveWeeklyVolume(baseWeeklyVolume, weekNumber);

  // --- Per-day easy duration ---
  const easyDayDurationS = clamp(
    Math.round(weeklyVolumeS / DEFAULT_CARDIO_DAYS),
    0,
    SESSION_CAP_S,
  );

  // --- Adjust for hard sessions ---
  const rawTargetDurationS = isHardSession
    ? Math.round(easyDayDurationS * HARD_SESSION_FRACTION)
    : easyDayDurationS;

  const targetDurationS = clamp(rawTargetDurationS, 0, SESSION_CAP_S);

  // --- Distance scaling ---
  const targetDistanceM = estimateDistance(recentCardioSessions, sport, targetDurationS);

  // --- Note ---
  const note = buildNote(zone, weekNumber, isHardSession, weeklyVolumeS);

  return {
    targetDistanceM,
    targetDurationS,
    targetZone,
    note,
  };
}

/**
 * Compute the weekly volume target in seconds.
 *
 * If `base` is 0, use a default of 30 min × 3 days for week 1 and ramp from
 * there. Otherwise ramp the caller-supplied base by (weekNumber − 1) × 10%.
 */
function resolveWeeklyVolume(base: number, weekNumber: number): number {
  const safeWeek = Math.max(1, weekNumber);
  const rampFactor = 1 + (safeWeek - 1) * 0.1;

  if (base <= 0) {
    // Default: 30 min per session × 3 sessions = 5 400 s for week 1.
    const defaultBase = 30 * 60 * DEFAULT_CARDIO_DAYS;
    return Math.round(defaultBase * rampFactor);
  }

  return Math.round(base * rampFactor);
}

/**
 * Estimate target distance by scaling recent pace to the duration target.
 *
 * Only sessions for the matching sport with both distance and duration > 0
 * are used. Returns null when no usable data exists.
 */
function estimateDistance(
  sessions: CardioSession[],
  sport: string,
  targetDurationS: number,
): number | null {
  const relevant = sessions.filter(
    (s) => s.sport === sport && s.distanceM > 0 && s.durationS > 0,
  );

  if (relevant.length === 0) return null;

  // Average pace (m/s) across recent sessions (last 5 max for recency).
  const recent = relevant.slice(-5);
  const avgPace =
    recent.reduce((sum, s) => sum + s.distanceM / s.durationS, 0) / recent.length;

  return Math.round(avgPace * targetDurationS);
}

/** Human-readable coaching note for the session card. */
function buildNote(
  zone: Zone,
  weekNumber: number,
  isHardSession: boolean,
  weeklyVolumeS: number,
): string {
  const weeklyMin = Math.round(weeklyVolumeS / 60);
  const zoneLabel = zoneDescription(zone);

  if (isHardSession) {
    return `Week ${weekNumber} · ${zoneLabel} — threshold work is shorter; ${weeklyMin} min weekly volume total.`;
  }

  return `Week ${weekNumber} · ${zoneLabel} — easy aerobic base; ${weeklyMin} min weekly volume total.`;
}

function zoneDescription(zone: Zone): string {
  switch (zone) {
    case 1: return 'Z1 recovery';
    case 2: return 'Z2 easy aerobic';
    case 3: return 'Z3 threshold';
    case 4: return 'Z4 VO₂ max';
    case 5: return 'Z5 max effort';
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
