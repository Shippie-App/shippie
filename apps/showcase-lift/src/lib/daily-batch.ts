/**
 * daily-batch.ts — On-device daily computation pass.
 *
 * Runs ONCE per day (guarded by localStorage 'shippie:lift:last-batch'),
 * or on-demand via runDailyBatch(). Produces the data Progress and Today
 * need without hitting a network.
 *
 * DESIGN PRINCIPLES:
 *   - Pure-ish: inject `now`, `signals`, and DB reference. No clock reads
 *     inside the pure helpers.
 *   - Never blocks the UI — caller must run async and show loading state.
 *   - Readiness as band-word only; raw signals stay on-device.
 *   - No LLM or AI calls here — AI rephrase lives in the caller (Today.tsx).
 */

import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  listRecentWorkouts,
  listSetsForWorkout,
  getSessionMetrics,
  upsertReadinessLog,
} from '../db/queries.ts';
import { scoreReadiness } from '../utils/readiness.ts';
import { deriveSignals } from './readiness-store.ts';
import { computeTrainingLoad } from '../utils/training-load.ts';
import { buildMorningBrief, buildNightlyRecap } from './coach-voice.ts';
import type { MorningBriefSignals, WeekStats } from './coach-voice.ts';
import type { ReadinessBand } from '../utils/readiness.ts';
import type { Modality } from '../engine/types.ts';
import { newId } from '../utils/ids.ts';
import { formatTonnage } from '../utils/format.ts';

export const LAST_BATCH_KEY = 'shippie:lift:last-batch';

// ─── Output types ────────────────────────────────────────────────────────────

export interface SportTrend {
  sport: Modality;
  /** Sport color CSS var name (e.g. 'var(--lift-accent)'). */
  colorVar: string;
  /** Display name. */
  label: string;
  /**
   * Human-readable value string:
   *   - Strength: '↑ 4%' or '↓ 2%' or '—'
   *   - Run/Swim/Ride: '12 km' or '—'
   *   - Mobility: '45 min' or '—'
   */
  valueDisplay: string;
  /** Progress fraction 0–1 for the bar (sessions done / planned). */
  barFraction: number;
  /** Bar is at reduced opacity when sessions are 0 / not yet done. */
  barDim: boolean;
  /** e.g. '2 of 3 sessions'. */
  countLabel: string;
  /** Actual sessions done this week. */
  sessionsDone: number;
  /** Planned sessions this week (0 if not applicable). */
  sessionsPlanned: number;
}

export interface BatchFooter {
  /** Total kg moved this week (strength tonnage). */
  kgMoved: number;
  /** Total km of cardio this week. */
  kmCardio: number;
  /** Readiness score (or null). */
  readinessScore: number | null;
  /** Readiness band. */
  readinessBand: ReadinessBand;
}

export interface DailyBatchOutput {
  /** ISO date this batch was run for. */
  date: string;
  /** Today coach-brief paragraph. */
  morningBrief: string;
  /** Progress page recap line. */
  nightlyRecap: string;
  /** Per-sport trend rows (only sports with a plan or history). */
  perSport: SportTrend[];
  /** Footer stats card. */
  footer: BatchFooter;
  /**
   * Whether the engine found a non-'none' adaptation.
   * Full adaptation result lives in lift-state.tsx (computeAdaptation).
   */
  hasAdaptation: boolean;
}

// ─── Input ───────────────────────────────────────────────────────────────────

export interface DailyBatchInput {
  db: ShippieLocalDb;
  /** ISO date string for "today" (injected for testability). */
  now: string;
  /** Raw readiness store JSON (pass localStorage value or fixture in tests). */
  readinessStoreJson: string | null;
  /** Today's prescribed modality (from todaysPrescription). */
  todayModality: Modality | null;
  /** Today's prescribed session title. */
  todayTitle: string | null;
  /** Sessions planned this week per sport (keyed by Modality). */
  plannedPerSport: Partial<Record<Modality, number>>;
  /**
   * Whether there's a sevenDayLoadDelta that indicates elevated load.
   * null = unknown.
   */
  sevenDayLoadDelta: number | null;
  /** Whether today is in a deload week. */
  isDeloadWeek: boolean;
}

// ─── Sport config ─────────────────────────────────────────────────────────────

const SPORT_CONFIG: Array<{
  sport: Modality;
  label: string;
  colorVar: string;
  unit: 'strength' | 'km' | 'min';
}> = [
  { sport: 'lift', label: 'Strength', colorVar: 'var(--lift-accent)', unit: 'strength' },
  { sport: 'run', label: 'Run', colorVar: 'var(--lift-run)', unit: 'km' },
  { sport: 'swim', label: 'Swim', colorVar: 'var(--lift-swim)', unit: 'km' },
  { sport: 'mobility', label: 'Mobility', colorVar: 'var(--lift-mobility)', unit: 'min' },
  { sport: 'ride', label: 'Ride', colorVar: 'var(--lift-ride)', unit: 'km' },
];

// ─── Main batch function ──────────────────────────────────────────────────────

/**
 * Run the daily batch over local data.
 *
 * This function accesses the DB but is still designed to be called with fixed
 * `now` for deterministic output. The DB calls are the only I/O side-effect.
 */
export async function runDailyBatch(input: DailyBatchInput): Promise<DailyBatchOutput> {
  const { db, now, readinessStoreJson, todayModality, todayTitle, plannedPerSport, sevenDayLoadDelta, isDeloadWeek } = input;

  const today = now.slice(0, 10); // 'YYYY-MM-DD'
  const nowMs = Date.parse(now);

  // 1. Recompute readiness
  let store: Record<string, unknown> = {};
  try {
    store = readinessStoreJson ? (JSON.parse(readinessStoreJson) as Record<string, unknown>) : {};
  } catch {
    store = {};
  }
  const signals = deriveSignals(store, nowMs);
  const readiness = scoreReadiness(signals);

  // 2. Persist readiness log entry for today
  try {
    await upsertReadinessLog(db, {
      id: newId('rl'),
      date: today,
      score: readiness.score,
      band: readiness.band,
      factors_json: JSON.stringify(readiness.factors),
    });
  } catch {
    // Non-fatal: batch continues even if persist fails
  }

  // 3. Load recent workouts for this week
  const recentWorkouts = await listRecentWorkouts(db, 50);

  const weekStart = getWeekStartMs(nowMs);

  // Workouts completed this week
  const thisWeekWorkouts = recentWorkouts.filter((w) => {
    if (!w.completed_at) return false;
    const t = Date.parse(w.completed_at);
    return t >= weekStart && t <= nowMs;
  });

  // 4. Gather all working sets for strength load computation
  const allSets: import('../db/schema.ts').SetRow[] = [];
  const strengthWorkouts = thisWeekWorkouts.filter((w) => !w.modality || w.modality === 'lift');
  for (const w of strengthWorkouts) {
    const sets = await listSetsForWorkout(db, w.id);
    allSets.push(...sets);
  }

  const load = computeTrainingLoad({ workingSets: allSets, now: nowMs });
  const kgMoved = load.acuteTonnage;

  // 5. Gather cardio metrics for km/min
  let kmCardio = 0;
  const cardioWorkouts = thisWeekWorkouts.filter((w) => w.modality && w.modality !== 'lift');
  for (const w of cardioWorkouts) {
    const metrics = await getSessionMetrics(db, w.id);
    if (metrics?.distance_m) {
      kmCardio += metrics.distance_m / 1000;
    }
  }

  // 6. Per-sport aggregates
  const sessionsByModality = new Map<Modality, number>();
  for (const w of thisWeekWorkouts) {
    const mod = (w.modality ?? 'lift') as Modality;
    sessionsByModality.set(mod, (sessionsByModality.get(mod) ?? 0) + 1);
  }

  // Compute per-sport distances/durations this week
  const kmByModality = new Map<Modality, number>();
  const minByModality = new Map<Modality, number>();
  for (const w of cardioWorkouts) {
    const mod = (w.modality ?? 'run') as Modality;
    const metrics = await getSessionMetrics(db, w.id);
    if (metrics) {
      if (metrics.distance_m) {
        kmByModality.set(mod, (kmByModality.get(mod) ?? 0) + metrics.distance_m / 1000);
      }
      if (metrics.duration_s) {
        minByModality.set(mod, (minByModality.get(mod) ?? 0) + metrics.duration_s / 60);
      }
    }
  }

  // Compute last-week tonnage for strength trend
  const lastWeekStart = weekStart - 7 * 24 * 60 * 60 * 1000;
  const lastWeekSets: import('../db/schema.ts').SetRow[] = [];
  const lastWeekStrengthWorkouts = recentWorkouts.filter((w) => {
    if (!w.completed_at || (w.modality && w.modality !== 'lift')) return false;
    const t = Date.parse(w.completed_at);
    return t >= lastWeekStart && t < weekStart;
  });
  for (const w of lastWeekStrengthWorkouts) {
    const sets = await listSetsForWorkout(db, w.id);
    lastWeekSets.push(...sets);
  }
  const lastWeekTonnage = lastWeekSets.reduce((acc, s) => acc + (s.weight ?? 0) * (s.reps ?? 0), 0);
  const thisWeekTonnage = allSets.reduce((acc, s) => acc + (s.weight ?? 0) * (s.reps ?? 0), 0);

  // 7. Build per-sport trend rows for display
  const perSport: SportTrend[] = SPORT_CONFIG.map(({ sport, label, colorVar, unit }) => {
    const done = sessionsByModality.get(sport) ?? 0;
    const planned = plannedPerSport[sport] ?? 0;

    let valueDisplay = '—';
    if (unit === 'strength') {
      if (thisWeekTonnage > 0 && lastWeekTonnage > 0) {
        const delta = ((thisWeekTonnage - lastWeekTonnage) / lastWeekTonnage) * 100;
        const sign = delta >= 0 ? '↑' : '↓';
        valueDisplay = `${sign} ${Math.abs(Math.round(delta))}%`;
      } else if (thisWeekTonnage > 0) {
        valueDisplay = `${formatTonnage(thisWeekTonnage)} kg`;
      }
    } else if (unit === 'km') {
      const km = kmByModality.get(sport) ?? 0;
      if (km > 0) valueDisplay = `${+(km.toFixed(1))} km`;
    } else if (unit === 'min') {
      const min = minByModality.get(sport) ?? 0;
      if (min > 0) valueDisplay = `${Math.round(min)} min`;
    }

    // Bar fraction: sessions done / sessions planned (capped at 1)
    const barFraction = planned > 0 ? Math.min(1, done / planned) : done > 0 ? 1 : 0;
    const barDim = done === 0;

    let countLabel = '';
    if (planned > 0) {
      const noun = sport === 'run' ? (planned > 1 ? 'runs' : 'run') : (planned > 1 ? 'sessions' : 'session');
      countLabel = `${done} of ${planned} ${noun}`;
    } else if (done > 0) {
      const noun = done > 1 ? 'sessions' : 'session';
      countLabel = `${done} ${noun}`;
    } else {
      // Provide a "scheduled" note for planned sports with 0 done
      if (sport === 'mobility') countLabel = 'scheduled Sat';
      else countLabel = planned > 0 ? `0 of ${planned}` : '';
    }

    return { sport, colorVar, label, valueDisplay, barFraction, barDim, countLabel, sessionsDone: done, sessionsPlanned: planned };
  }).filter((row) => {
    // Only show sports with planned sessions or recorded sessions this week
    return row.sessionsPlanned > 0 || row.sessionsDone > 0;
  });

  // If no sports have data, show at least Strength as the default
  if (perSport.length === 0) {
    const strengthConfig = SPORT_CONFIG[0]!;
    perSport.push({
      sport: 'lift',
      colorVar: strengthConfig.colorVar,
      label: strengthConfig.label,
      valueDisplay: '—',
      barFraction: 0,
      barDim: true,
      countLabel: 'Log a session to start',
      sessionsDone: 0,
      sessionsPlanned: 0,
    });
  }

  // 8. Build voice strings
  const totalDone = thisWeekWorkouts.length;
  const totalPlanned = Object.values(plannedPerSport).reduce((a, b) => a + (b ?? 0), 0);

  const loadClean = !load.recommendDeload && load.band !== 'overreaching';
  const hasRecoveryDebt = load.recommendDeload || (sevenDayLoadDelta !== null && sevenDayLoadDelta > 0.3);

  const briefSignals: MorningBriefSignals = {
    readinessBand: readiness.band,
    todayModality,
    todayTitle,
    sessionsDone: totalDone,
    sessionsPlanned: totalPlanned,
    isDeloadWeek,
    loadBalanced: loadClean,
  };
  const morningBrief = buildMorningBrief(briefSignals);

  const weekStats: WeekStats = {
    sessionsDone: totalDone,
    sessionsPlanned: totalPlanned,
    loadClean,
    kgMoved: Math.round(kgMoved),
    kmCardio: +kmCardio.toFixed(1),
    hasRecoveryDebt,
  };
  const nightlyRecap = buildNightlyRecap(weekStats);

  // 9. Check adaptation flag (sevenDayLoadDelta > 0.18 or readiness caution = potential adaptation)
  const hasAdaptation = (sevenDayLoadDelta !== null && sevenDayLoadDelta >= 0.18) ||
    readiness.band === 'caution';

  return {
    date: today,
    morningBrief,
    nightlyRecap,
    perSport,
    footer: {
      kgMoved: Math.round(kgMoved),
      kmCardio: +kmCardio.toFixed(1),
      readinessScore: readiness.score,
      readinessBand: readiness.band,
    },
    hasAdaptation,
  };
}

// ─── Batch trigger guard ──────────────────────────────────────────────────────

/**
 * Check whether the batch needs to run (once per calendar day).
 * Returns true if it should run.
 */
export function batchShouldRun(todayIso: string): boolean {
  try {
    const last = localStorage.getItem(LAST_BATCH_KEY);
    return last !== todayIso;
  } catch {
    return true;
  }
}

/**
 * Mark the batch as having run for today.
 */
export function markBatchRan(todayIso: string): void {
  try {
    localStorage.setItem(LAST_BATCH_KEY, todayIso);
  } catch {
    // ignore — private mode
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Returns the start of the ISO week (Monday) containing `nowMs` in ms. */
function getWeekStartMs(nowMs: number): number {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  const jsDay = d.getDay(); // 0=Sun
  const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;
  d.setDate(d.getDate() - mondayOffset);
  return d.getTime();
}
