/**
 * Letter week-label (C9) — show the full week range, not a single start date.
 * weekEnding is the Saturday; the week runs from the prior Sunday.
 */
import { describe, it, expect } from 'bun:test';
import { formatWeekLabel } from './Letter';

describe('formatWeekLabel', () => {
  it('shows a same-month range as "week of D–D mon"', () => {
    // Saturday 27 Jun 2026 → week Sun 21 Jun .. Sat 27 Jun
    expect(formatWeekLabel('2026-06-27')).toBe('week of 21–27 jun');
  });

  it('includes both months when the week spans a boundary', () => {
    // Saturday 4 Jul 2026 → week Sun 28 Jun .. Sat 4 Jul
    expect(formatWeekLabel('2026-07-04')).toBe('week of 28 jun–4 jul');
  });

  it('does not read as a single stale day', () => {
    const label = formatWeekLabel('2026-06-27');
    expect(label).toContain('–');
    expect(label.startsWith('week of')).toBe(true);
  });
});
