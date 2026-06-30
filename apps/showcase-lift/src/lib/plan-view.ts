/**
 * plan-view.ts — Shared helpers for week-of-block display.
 *
 * The single source of truth for "which week is the active (current) week?"
 * Used by both Plan.tsx and You.tsx so they always agree.
 */

import type { ProgramWeek } from '../db/schema.ts';

/**
 * Compute the index (0-based) of the current week in the given program weeks
 * array. Returns:
 *   1. The weekIndex stored in the active-program localStorage pointer, if
 *      present and valid.
 *   2. The first non-deload week's weekIndex, as a safe fallback.
 *   3. 0 if the array is empty.
 *
 * This is the canonical computation — import it in Plan.tsx and You.tsx
 * instead of duplicating the logic.
 */
export function getActiveWeekIndex(weeks: ProgramWeek[]): number {
  if (weeks.length === 0) return 0;

  // Check localStorage-based active-program pointer first.
  try {
    const raw = localStorage.getItem('shippie:lift:active-program');
    if (raw) {
      const parsed = JSON.parse(raw) as { weekIndex?: number };
      if (typeof parsed.weekIndex === 'number') {
        // Validate that this weekIndex actually exists in our weeks array.
        const exists = weeks.some((w) => w.week_index === parsed.weekIndex);
        if (exists) return parsed.weekIndex;
      }
    }
  } catch {
    // ignore — private mode or JSON parse error
  }

  // Fallback: first non-deload week, or week_index 0.
  const first = weeks.find((w) => !w.is_deload);
  return first ? first.week_index : 0;
}
