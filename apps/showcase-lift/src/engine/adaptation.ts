/**
 * Adaptation pass — runs once per day to adjust the plan based on readiness,
 * load signals, and missed sessions.
 *
 * Priority order:
 *   1. deload  — readiness < 50 AND 7-day load delta > 0.3
 *   2. ease    — missed days this week
 *   3. shift   — load rising (delta > 0.2) but no missed days
 *   4. none    — all signals within bounds
 *
 * The function operates on a snapshot of the plan; mutations are applied
 * in-place on that snapshot. The returned AdaptationResult carries week/day
 * coordinates so the caller can revert if the user declines the suggestion.
 */

import type {
  AdaptationContext,
  AdaptationResult,
  TrainingPlan,
  PlanDay,
  PlanWeek,
} from './types.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Find the first PlanWeek whose date range encompasses `today`, or the first
 *  week that still has uncompleted days (fallback). */
function findCurrentWeek(weeks: PlanWeek[], today: string): PlanWeek | null {
  // Try to match by date range first.
  for (const week of weeks) {
    if (week.dateFrom && week.dateTo) {
      if (today >= week.dateFrom && today <= week.dateTo) {
        return week;
      }
    }
  }
  // Fallback: first week with at least one uncompleted day.
  for (const week of weeks) {
    const hasIncomplete = week.days.some(
      (d) => d.prescription !== null && !d.completedSessionId,
    );
    if (hasIncomplete) return week;
  }
  return null;
}

/** Find the first PlanDay across all weeks that is a hard day and incomplete. */
function findFirstHardUncompletedDay(
  weeks: PlanWeek[],
): { week: PlanWeek; day: PlanDay; weekIndex: number; dayIndex: number } | null {
  for (const week of weeks) {
    for (const day of week.days) {
      if (
        day.prescription?.hardDay === true &&
        !day.completedSessionId
      ) {
        return {
          week,
          day,
          weekIndex: week.weekIndex,
          dayIndex: day.dayIndex,
        };
      }
    }
  }
  return null;
}

/** Human-readable label for a prescription. */
function prescriptionLabel(day: PlanDay): string {
  const p = day.prescription;
  if (!p) return 'Rest';
  return p.title || p.modality;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Runs the daily adaptation pass over a plan snapshot and returns a result
 * describing what (if anything) was changed.
 *
 * @param context    - Daily signals: readiness, load delta, missed days, now.
 * @param planSnapshot - A snapshot of the current TrainingPlan. This function
 *                       mutates it in-place for the chosen adaptation, so
 *                       callers should clone if they need the original.
 */
export function adaptPlan(
  context: AdaptationContext,
  planSnapshot: TrainingPlan,
): AdaptationResult {
  const { readiness, sevenDayLoadDelta, missedDayIndices, now } = context;
  const { weeks } = planSnapshot;

  // ── 1. DELOAD ──────────────────────────────────────────────────────────────
  const shouldDeload =
    readiness !== null &&
    readiness < 50 &&
    sevenDayLoadDelta !== null &&
    sevenDayLoadDelta > 0.3;

  if (shouldDeload) {
    const currentWeek = findCurrentWeek(weeks, now);

    if (currentWeek) {
      // Mark every remaining (uncompleted) day in this week as a deload day.
      for (const day of currentWeek.days) {
        if (day.prescription !== null && !day.completedSessionId) {
          day.prescription.isDeload = true;
          day.prescription.loadPct = Math.min(day.prescription.loadPct, 0.6);
        }
      }
      currentWeek.isDeload = true;

      return {
        action: 'deload',
        reason: `Readiness is ${readiness} and load has climbed ${Math.round((sevenDayLoadDelta ?? 0) * 100)}% this week — switching remaining days to deload intensity.`,
        headline: 'Week converted to deload.',
        why: {
          readiness,
          sevenDayLoadPct: sevenDayLoadDelta,
          deloadNote: 'Remaining days scaled to 60% load.',
        },
        weekIndex: currentWeek.weekIndex,
      };
    }
  }

  // ── 2. EASE ────────────────────────────────────────────────────────────────
  if (missedDayIndices.length > 0) {
    const found = findFirstHardUncompletedDay(weeks);

    if (found) {
      const { day, week } = found;
      const beforeLabel = prescriptionLabel(day);

      // Mutate the prescription in-place.
      const p = day.prescription!;
      p.hardDay = false;
      p.loadPct = +(p.loadPct * 0.8).toFixed(4);
      p.title = p.title ? `${p.title} · eased` : `${p.modality} · eased`;

      const afterLabel = prescriptionLabel(day);

      return {
        action: 'ease',
        reason: `You missed ${missedDayIndices.length} session${missedDayIndices.length > 1 ? 's' : ''} this week — eased the next hard day to protect recovery.`,
        headline: `Eased ${afterLabel.replace(' · eased', '')}.`,
        before: beforeLabel,
        now: afterLabel,
        why: {
          readiness,
          sevenDayLoadPct: sevenDayLoadDelta,
        },
        weekIndex: found.weekIndex,
        dayIndex: found.dayIndex,
      };
    }
  }

  // ── 3. SHIFT ───────────────────────────────────────────────────────────────
  const shouldShift =
    sevenDayLoadDelta !== null &&
    sevenDayLoadDelta > 0.2 &&
    missedDayIndices.length === 0;

  if (shouldShift) {
    const found = findFirstHardUncompletedDay(weeks);

    if (found) {
      const { day, week } = found;
      const targetDayIndex = day.dayIndex;
      const adjacentIndex = targetDayIndex + 1;

      // Try to swap with adjacent day if it exists in the same week.
      const adjacentDay = week.days.find((d) => d.dayIndex === adjacentIndex);

      if (adjacentDay) {
        // Swap dayIndex values.
        const tmpIndex = day.dayIndex;
        day.dayIndex = adjacentDay.dayIndex;
        adjacentDay.dayIndex = tmpIndex;

        // Also swap date labels if present.
        const tmpDate = day.date;
        day.date = adjacentDay.date;
        adjacentDay.date = tmpDate;
      } else {
        // No adjacent day — just push it forward by one.
        day.dayIndex = adjacentIndex;
        if (day.date) {
          const d = new Date(new Date(day.date).getTime() + 86400000);
          day.date = d.toISOString().slice(0, 10);
        }
      }

      const beforeLabel = prescriptionLabel(day);

      return {
        action: 'shift',
        reason: `Load has increased ${Math.round((sevenDayLoadDelta ?? 0) * 100)}% this week — shifted the next hard day by one day to allow more recovery.`,
        headline: `Shifted ${beforeLabel}.`,
        before: `Day ${targetDayIndex}: ${beforeLabel}`,
        now: `Day ${day.dayIndex}: ${beforeLabel}`,
        why: {
          sevenDayLoadPct: sevenDayLoadDelta,
          readiness,
        },
        weekIndex: found.weekIndex,
        dayIndex: day.dayIndex,
      };
    }
  }

  // ── 4. NONE ────────────────────────────────────────────────────────────────
  return {
    action: 'none',
    reason: 'All signals within normal range — plan unchanged.',
    why: {
      readiness,
      sevenDayLoadPct: sevenDayLoadDelta,
    },
  };
}
