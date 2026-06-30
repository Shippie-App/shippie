/**
 * Today copy + check-in counting (C1).
 *
 * A "check-in" is any day this week with a mood OR a small thing — so the
 * weekly summary must read "check-in(s)", never "day(s) of little things"
 * (which is wrong after a mood-only day).
 */
import { describe, it, expect } from 'bun:test';
import type { DayLog } from '../lib/store';
import { checkInCountLabel, weekDaysLogged } from './Today';

function dayLog(partial: Partial<DayLog>): DayLog {
  return { things: {}, ...partial } as DayLog;
}

describe('checkInCountLabel', () => {
  it('is singular for one check-in', () => {
    expect(checkInCountLabel(1)).toBe('1 check-in this week');
  });
  it('is plural otherwise', () => {
    expect(checkInCountLabel(0)).toBe('0 check-ins this week');
    expect(checkInCountLabel(3)).toBe('3 check-ins this week');
  });
  it('never says "little things"', () => {
    expect(checkInCountLabel(1)).not.toContain('little things');
  });
});

describe('weekDaysLogged', () => {
  // Reference: Wednesday 24 June 2026 — week runs Sun 21 → Sat 27.
  const ref = new Date('2026-06-24T12:00:00');

  it('counts a mood-only day as a check-in', () => {
    const count = weekDaysLogged({ '2026-06-22': dayLog({ mood: 'okay' as DayLog['mood'] }) }, ref);
    expect(count).toBe(1);
  });

  it('counts a things-only day as a check-in', () => {
    const count = weekDaysLogged(
      { '2026-06-23': dayLog({ things: { water: { kind: 'water', action: 'done', at: 0 } } }) },
      ref,
    );
    expect(count).toBe(1);
  });

  it('ignores empty days and days outside this week', () => {
    const count = weekDaysLogged(
      {
        '2026-06-23': dayLog({ mood: 'okay' as DayLog['mood'] }), // in week
        '2026-06-24': dayLog({}), // empty → not a check-in
        '2026-06-14': dayLog({ mood: 'okay' as DayLog['mood'] }), // last week
      },
      ref,
    );
    expect(count).toBe(1);
  });
});
