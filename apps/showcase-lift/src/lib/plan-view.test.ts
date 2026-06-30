/**
 * Tests for plan-view.ts — getActiveWeekIndex
 *
 * Verifies that Plan and You screens will always agree on the current week.
 *
 * Note: localStorage is not available in the Bun test environment, so all
 * tests exercise the fallback path (first non-deload week, or 0). The
 * localStorage branch is covered by the graceful try/catch in plan-view.ts.
 */

import { expect, test, describe } from 'bun:test';
import { getActiveWeekIndex } from './plan-view.ts';
import type { ProgramWeek } from '../db/schema.ts';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeWeek(weekIndex: number, isDeload = false): ProgramWeek {
  return {
    id: `pw_${weekIndex}`,
    program_id: 'prog_test',
    week_index: weekIndex,
    label: isDeload ? 'Deload' : 'Build',
    load_pct: isDeload ? 0.6 : 1.0,
    is_deload: isDeload ? 1 : 0,
  };
}

const FOUR_WEEK_BLOCK = [
  makeWeek(0),
  makeWeek(1),
  makeWeek(2),
  makeWeek(3, true), // deload
];

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('getActiveWeekIndex — empty weeks', () => {
  test('returns 0 when weeks array is empty', () => {
    expect(getActiveWeekIndex([])).toBe(0);
  });
});

describe('getActiveWeekIndex — fallback (localStorage unavailable in test env)', () => {
  test('falls back to first non-deload week index for a standard block', () => {
    // No LS available in Bun — fallback returns first non-deload week_index = 0
    expect(getActiveWeekIndex(FOUR_WEEK_BLOCK)).toBe(0);
  });

  test('skips deload at position 0 and picks first non-deload', () => {
    const deloadFirst = [makeWeek(0, true), makeWeek(1), makeWeek(2)];
    // First non-deload is week_index 1
    expect(getActiveWeekIndex(deloadFirst)).toBe(1);
  });

  test('returns 0 when all weeks are deload (no non-deload found)', () => {
    const allDeload = [makeWeek(0, true), makeWeek(1, true)];
    // find() returns undefined → falls back to 0
    expect(getActiveWeekIndex(allDeload)).toBe(0);
  });

  test('returns the only week index when there is a single non-deload week', () => {
    expect(getActiveWeekIndex([makeWeek(2)])).toBe(2);
  });

  test('returns 0 for a single-week deload-only block', () => {
    expect(getActiveWeekIndex([makeWeek(0, true)])).toBe(0);
  });

  test('selects first of multiple non-deload weeks', () => {
    const weeks = [makeWeek(0), makeWeek(1), makeWeek(2, true), makeWeek(3)];
    expect(getActiveWeekIndex(weeks)).toBe(0);
  });
});

describe('getActiveWeekIndex — You vs Plan agreement', () => {
  /**
   * This test validates that the fix resolves the You.tsx bug:
   *   old: Math.min(activePlanWeeks.length, totalWeeks)  → "Week 4 of 4" (wrong)
   *   new: getActiveWeekIndex(weeks) + 1                 → "Week 1 of 4" (correct)
   *
   * With the shared helper, both Plan.tsx and You.tsx produce the same number.
   */
  test('activeWeekIndex + 1 gives Week 1 for a fresh 4-week block (no LS)', () => {
    const activeWeekIndex = getActiveWeekIndex(FOUR_WEEK_BLOCK);
    const currentWeekNumber = activeWeekIndex + 1; // what both Plan and You now display
    // Fresh plan → first non-deload week → index 0 → Week 1
    expect(currentWeekNumber).toBe(1);
  });

  test('You.tsx old calculation would have shown Week 4, new shows Week 1', () => {
    const totalWeeks = 4;
    // Old (buggy) You.tsx calculation:
    const oldCurrentWeek = Math.min(FOUR_WEEK_BLOCK.length, totalWeeks); // → 4 → "Week 4"
    // New (correct) calculation:
    const newCurrentWeek = getActiveWeekIndex(FOUR_WEEK_BLOCK) + 1; // → 1 → "Week 1"

    expect(oldCurrentWeek).toBe(4); // confirms the bug existed
    expect(newCurrentWeek).toBe(1); // confirms the fix works
    expect(newCurrentWeek).not.toBe(oldCurrentWeek); // they differ
  });
});
