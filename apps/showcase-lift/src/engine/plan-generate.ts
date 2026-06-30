/**
 * Deterministic plan generation and serialisation.
 *
 * generatePlan      — produces a full TrainingPlan from a PlanRequest.
 * planToProgramRows — converts that plan into the DB row shapes used by
 *                     programs / program_weeks / program_sessions.
 *
 * Rules:
 *   - No Date.now(), Math.random(), or argless new Date().
 *   - The `now` parameter is the authority for all timestamps.
 *   - Block templates, periodization, and load-balancing come from sibling
 *     engine modules (never reproduced here).
 */

import type {
  PlanRequest,
  TrainingPlan,
  PlanWeek,
  PlanDay,
  PlanDayPrescription,
  Modality,
  Zone,
  LiftSessionFocus,
} from './types.ts';
import type { Program, ProgramWeek, ProgramSession } from '../db/schema.ts';
import { getBlockTemplate } from './block-templates.ts';
import { buildPeriodization } from './periodization.ts';
import { sequenceWeek } from './load-balance.ts';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Base cardio duration for Z2 sessions in seconds (30 min). */
const Z2_BASE_S = 1800;

/**
 * Returns an ISO date string `startDate + offsetDays` without constructing a
 * new Date() without arguments or using Date.now().
 */
function addDays(startDate: string, offsetDays: number): string {
  return new Date(
    new Date(startDate).getTime() + offsetDays * 86400000,
  )
    .toISOString()
    .slice(0, 10);
}

/**
 * Builds a cardio prescription title + detail from modality and zone.
 */
function cardioPrescription(
  modality: Modality,
  zone: Zone,
  durationS: number,
  loadPct: number,
  isDeload: boolean,
): Pick<PlanDayPrescription, 'title' | 'detail'> {
  const sport = modality === 'run' ? 'run'
    : modality === 'swim' ? 'swim'
    : modality === 'ride' ? 'ride'
    : modality === 'walk' ? 'walk'
    : 'mobility session';

  const durationMin = Math.round((durationS * loadPct) / 60);
  const intensityLabel = zone <= 2 ? 'Easy' : 'Tempo';

  const title = `Zone ${zone} ${sport}`;
  const detail = `${intensityLabel} · ${durationMin} min`;
  return { title, detail };
}

/**
 * Builds a lift prescription title + detail from the sport token (e.g. 'upper',
 * 'lower', 'squat+bench+row') and intensity label.
 */
function liftPrescription(
  sport: string,
  intensity: 'hard' | 'moderate' | 'easy',
): Pick<PlanDayPrescription, 'title' | 'detail' | 'liftFocus'> {
  const intensityLabel =
    intensity === 'hard' ? 'Strength'
    : intensity === 'moderate' ? 'Hypertrophy'
    : 'Recovery';

  // Format the body-part label.
  const bodyLabel =
    sport === 'upper' ? 'Upper body'
    : sport === 'lower' ? 'Lower body'
    : sport === 'full' ? 'Full body'
    : sport; // compound day token like 'squat+bench+row'

  const title = `${bodyLabel} · ${intensityLabel}`;

  // Short detail line.
  const detail =
    sport === 'upper' ? 'Push / pull'
    : sport === 'lower' ? 'Squat / hinge'
    : sport === 'full' ? 'Push / pull / legs'
    : sport.replace(/\+/g, ' · ');

  return { title, detail, liftFocus: liftFocusFromSport(sport) };
}

function liftFocusFromSport(sport: string): LiftSessionFocus {
  if (sport === 'upper') return 'upper';
  if (sport === 'lower') return 'lower';
  if (sport === 'full') return 'full';
  if (sport === 'deadlift+press+pull') return 'deadlift-press-pull';
  return 'squat-bench-row';
}

// ---------------------------------------------------------------------------
// generatePlan
// ---------------------------------------------------------------------------

/**
 * Produces a full multi-week TrainingPlan from the user's PlanRequest.
 *
 * @param request - User's onboarding choices.
 * @param now     - Reference timestamp (no clock access inside the engine).
 * @param genId   - Optional deterministic id override (for tests / replay).
 */
export function generatePlan(
  request: PlanRequest,
  now: Date,
  genId?: string,
): TrainingPlan {
  const { goal, daysPerWeek, sports, startDate } = request;
  const liftDurationS = sessionLengthToSeconds(request.sessionLengthMinutes);

  // 1. Get the block descriptor (name + pattern + length).
  const descriptor = getBlockTemplate(
    goal,
    daysPerWeek,
    sports as string[],
  );

  // 2. Build the periodization schedule (one entry per week).
  const periodization = buildPeriodization(descriptor);

  // 3. Build each week.
  const weeks: PlanWeek[] = periodization.map((period) => {
    const { weekIndex, load_pct, isDeload, label } = period;

    // Calculate date range for this week if calendar-anchored.
    let dateFrom: string | null = null;
    let dateTo: string | null = null;
    if (startDate) {
      dateFrom = addDays(startDate, weekIndex * 7);
      dateTo = addDays(startDate, weekIndex * 7 + 6);
    }

    // 4. Generate raw days by cycling through the weeklyPattern.
    const rawDays: PlanDay[] = descriptor.weeklyPattern.map(
      (template, slotIndex) => {
        const isHard = template.intensity === 'hard';
        const isLift = template.modality === 'lift';

        let prescription: PlanDayPrescription;

        if (isLift) {
          const { title, detail, liftFocus } = liftPrescription(template.sport, template.intensity);
          prescription = {
            modality: 'lift',
            title,
            detail,
            hardDay: isHard,
            isDeload,
            loadPct: load_pct / 100,
            templateId: null,
            liftFocus,
            targetDurationS: liftDurationS,
          };
        } else {
          // Cardio modality.
          const cardioModality = template.modality;
          const zone: Zone = isHard ? 3 : 2;

          // Duration: Z2 base scaled by load_pct; Z3 = 60% of Z2 base.
          const baseZ2 = Z2_BASE_S;
          const baseDuration = zone === 2 ? baseZ2 : baseZ2 * 0.6;
          // Scale by week number to build volume gently (capped at 1.5×).
          const weekScale = Math.min(1 + weekIndex * 0.04, 1.5);
          const durationS = Math.round(baseDuration * weekScale);

          const { title, detail } = cardioPrescription(
            cardioModality,
            zone,
            durationS,
            load_pct / 100,
            isDeload,
          );

          prescription = {
            modality: cardioModality,
            title,
            detail,
            hardDay: isHard,
            isDeload,
            loadPct: load_pct / 100,
            targetZone: zone,
            targetDurationS: durationS,
            targetDistanceM: null,
            templateId: null,
          };
        }

        // Assign calendar date if anchored.
        const date = startDate
          ? addDays(startDate, weekIndex * 7 + slotIndex)
          : null;

        return {
          dayIndex: slotIndex,
          date,
          prescription,
          completedSessionId: null,
        };
      },
    );

    // 5. Reorder so no two hard days are adjacent.
    const days = sequenceWeek(rawDays);

    return {
      weekIndex,
      label,
      isDeload,
      dateFrom,
      dateTo,
      days,
    };
  });

  const id = genId ?? `plan_${now.getTime().toString(36)}`;

  return {
    id,
    goal,
    name: `${descriptor.name}`,
    blockLengthWeeks: descriptor.blockLengthWeeks,
    daysPerWeek,
    sports,
    weeks,
    createdAt: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// planToProgramRows
// ---------------------------------------------------------------------------

/**
 * Converts a TrainingPlan into the three DB row shapes that the store layer
 * writes into programs / program_weeks / program_sessions.
 *
 * - `program`  — one row, mirrors the plan's identity fields.
 * - `weeks`    — one ProgramWeek per PlanWeek with the periodization metadata.
 * - `sessions` — one ProgramSession per day slot (0..daysPerWeek-1), using
 *                week 0 as the template for the session rotation.
 */
export function planToProgramRows(plan: TrainingPlan): {
  program: Program;
  weeks: ProgramWeek[];
  sessions: ProgramSession[];
} {
  // ── Program ────────────────────────────────────────────────────────────────
  const program: Program = {
    id: plan.id,
    name: plan.name,
    weeks: plan.blockLengthWeeks,
    source: 'custom',
    created_at: plan.createdAt,
    notes: null,
  };

  // ── ProgramWeeks ───────────────────────────────────────────────────────────
  const weeks: ProgramWeek[] = plan.weeks.map((planWeek) => {
    // Extract load_pct from any non-rest day prescription in this week,
    // defaulting to 1.0 if no prescription found.
    const samplePrescription = planWeek.days.find(
      (d) => d.prescription !== null,
    )?.prescription;
    const load_pct = samplePrescription?.loadPct ?? 1.0;

    return {
      id: `pw_${plan.id}_${planWeek.weekIndex}`,
      program_id: plan.id,
      week_index: planWeek.weekIndex,
      label: planWeek.label,
      load_pct,
      is_deload: planWeek.isDeload ? 1 : 0,
    };
  });

  // ── ProgramSessions ────────────────────────────────────────────────────────
  // Use week 0's days as the canonical session rotation template.
  const templateWeek = plan.weeks[0];
  const sessions: ProgramSession[] = (templateWeek?.days ?? []).map((day) => {
    const p = day.prescription;

    // Build optional target JSON. Lift sessions use the same metadata column
    // for movement focus and duration so generated plans survive reload/admin sync.
    let target_meta_json: string | null = null;
      if (p) {
        const meta: Record<string, number | string | null | undefined> = {};
        if (p.targetDistanceM != null) meta.distance_m = p.targetDistanceM;
        if (p.targetDurationS != null) meta.duration_s = p.targetDurationS;
        if (p.targetZone != null) meta.zone = p.targetZone;
        if (p.liftFocus) meta.lift_focus = p.liftFocus;
        if (Object.keys(meta).length > 0) {
          target_meta_json = JSON.stringify(meta);
        }
      }

    return {
      id: `ps_${plan.id}_${day.dayIndex}`,
      program_id: plan.id,
      day_index: distributeTrainingDay(plan.daysPerWeek, day.dayIndex),
      label: p?.title ?? 'Rest',
      template_id: p?.templateId ?? '',
      modality: (p?.modality ?? 'lift') as Modality,
      target_meta_json,
    };
  });

  return { program, weeks, sessions };
}

function distributeTrainingDay(daysPerWeek: number, ordinal: number): number {
  const patterns: Record<number, number[]> = {
    1: [0],
    2: [0, 3],
    3: [0, 2, 4],
    4: [0, 1, 3, 5],
    5: [0, 1, 2, 4, 5],
    6: [0, 1, 2, 3, 4, 5],
    7: [0, 1, 2, 3, 4, 5, 6],
  };
  const clamped = Math.max(1, Math.min(7, daysPerWeek));
  return patterns[clamped]?.[ordinal] ?? ordinal % 7;
}

function sessionLengthToSeconds(minutes: number | null | undefined): number {
  const safeMinutes = Number.isFinite(minutes) ? Number(minutes) : 45;
  return Math.round(Math.max(15, Math.min(180, safeMinutes)) * 60);
}
