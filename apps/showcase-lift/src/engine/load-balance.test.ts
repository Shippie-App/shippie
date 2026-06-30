import { describe, it, expect } from 'bun:test';
import { computeDayLoad } from './load-balance.ts';
import { sequenceWeek } from './load-balance.ts';
import type { PlanDay } from './types.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeDay(
  dayIndex: number,
  hardDay: boolean,
  modality: 'lift' | 'run' = 'lift',
  targetDurationS = 1800,
): PlanDay {
  return {
    dayIndex,
    prescription: {
      modality,
      title: 'Test',
      detail: 'Test',
      hardDay,
      isDeload: false,
      loadPct: 0.85,
      targetZone: modality === 'run' ? 2 : null,
      targetDurationS: modality === 'run' ? targetDurationS : null,
    },
  };
}

function makeRestDay(dayIndex: number): PlanDay {
  return { dayIndex, prescription: null };
}

// ---------------------------------------------------------------------------
// computeDayLoad
// ---------------------------------------------------------------------------

describe('computeDayLoad', () => {
  it('lift day with loadPct=1.0 → strengthLoad=5000, cardioLoad=0, totalLoad=5000', () => {
    const day: PlanDay = {
      dayIndex: 0,
      prescription: {
        modality: 'lift',
        title: 'Test',
        detail: 'Test',
        hardDay: false,
        isDeload: false,
        loadPct: 1.0,
        targetZone: null,
        targetDurationS: null,
      },
    };
    const result = computeDayLoad(day);
    expect(result.strengthLoad).toBe(5000);
    expect(result.cardioLoad).toBe(0);
    expect(result.totalLoad).toBe(5000);
  });

  it('lift day with hardDay=true → hardDay=true in result', () => {
    const day = makeDay(0, true, 'lift');
    const result = computeDayLoad(day);
    expect(result.hardDay).toBe(true);
  });

  it('lift day with hardDay=false → hardDay=false in result', () => {
    const day = makeDay(0, false, 'lift');
    const result = computeDayLoad(day);
    expect(result.hardDay).toBe(false);
  });

  it('cardio Z2 day (targetDurationS=1800, targetZone=2) → cardioLoad=30, strengthLoad=0', () => {
    const day: PlanDay = {
      dayIndex: 0,
      prescription: {
        modality: 'run',
        title: 'Easy run',
        detail: '30 min Z2',
        hardDay: false,
        isDeload: false,
        loadPct: 0.0,
        targetZone: 2,
        targetDurationS: 1800,
      },
    };
    const result = computeDayLoad(day);
    // (1800 / 60) × 1.0 = 30
    expect(result.cardioLoad).toBe(30);
    expect(result.strengthLoad).toBe(0);
    expect(result.totalLoad).toBe(30);
  });

  it('cardio Z4 day (targetDurationS=1200, targetZone=4) → cardioLoad=40', () => {
    const day: PlanDay = {
      dayIndex: 0,
      prescription: {
        modality: 'run',
        title: 'Tempo',
        detail: '20 min Z4',
        hardDay: true,
        isDeload: false,
        loadPct: 0.0,
        targetZone: 4,
        targetDurationS: 1200,
      },
    };
    const result = computeDayLoad(day);
    // (1200 / 60) × 2.0 = 40
    expect(result.cardioLoad).toBe(40);
    expect(result.strengthLoad).toBe(0);
    expect(result.totalLoad).toBe(40);
  });

  it('rest day (prescription=null) → all zeros, hardDay=false', () => {
    const day = makeRestDay(3);
    const result = computeDayLoad(day);
    expect(result.strengthLoad).toBe(0);
    expect(result.cardioLoad).toBe(0);
    expect(result.totalLoad).toBe(0);
    expect(result.hardDay).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// sequenceWeek
// ---------------------------------------------------------------------------

describe('sequenceWeek', () => {
  it('3 hard + 2 easy → no two consecutive hardDay=true in result', () => {
    const days: PlanDay[] = [
      makeDay(0, true),
      makeDay(1, true),
      makeDay(2, true),
      makeDay(3, false),
      makeDay(4, false),
    ];
    const result = sequenceWeek(days);
    for (let i = 0; i < result.length - 1; i++) {
      const a = result[i]!.prescription?.hardDay ?? false;
      const b = result[i + 1]!.prescription?.hardDay ?? false;
      expect(a && b).toBe(false);
    }
  });

  it('after sequencing, no two adjacent hardDay=true days (alias)', () => {
    const days: PlanDay[] = [
      makeDay(0, true),
      makeDay(1, true),
      makeDay(2, false),
      makeDay(3, true),
      makeDay(4, false),
    ];
    const result = sequenceWeek(days);
    for (let i = 0; i < result.length - 1; i++) {
      const a = result[i]!.prescription?.hardDay ?? false;
      const b = result[i + 1]!.prescription?.hardDay ?? false;
      expect(a && b).toBe(false);
    }
  });

  it('dayIndex values in result match position (0..n-1)', () => {
    const days: PlanDay[] = [
      makeDay(0, true),
      makeDay(1, false),
      makeDay(2, true),
      makeDay(3, false),
      makeDay(4, false),
    ];
    const result = sequenceWeek(days);
    result.forEach((day, i) => {
      expect(day.dayIndex).toBe(i);
    });
  });

  it('7-day week with 4 hard → no two adjacent hard days', () => {
    const days: PlanDay[] = [
      makeDay(0, true),
      makeDay(1, true),
      makeDay(2, true),
      makeDay(3, true),
      makeDay(4, false),
      makeDay(5, false),
      makeDay(6, false),
    ];
    const result = sequenceWeek(days);
    expect(result).toHaveLength(7);
    for (let i = 0; i < result.length - 1; i++) {
      const a = result[i]!.prescription?.hardDay ?? false;
      const b = result[i + 1]!.prescription?.hardDay ?? false;
      expect(a && b).toBe(false);
    }
  });

  it('input order does not matter — output is always valid (no adjacent hard days)', () => {
    // Provide days in reverse-difficulty order
    const days: PlanDay[] = [
      makeDay(0, false),
      makeDay(1, false),
      makeDay(2, true),
      makeDay(3, false),
      makeDay(4, true),
      makeDay(5, true),
      makeDay(6, false),
    ];
    const result = sequenceWeek(days);
    for (let i = 0; i < result.length - 1; i++) {
      const a = result[i]!.prescription?.hardDay ?? false;
      const b = result[i + 1]!.prescription?.hardDay ?? false;
      expect(a && b).toBe(false);
    }
  });

  it('all easy days → output is valid (no hard days at all)', () => {
    const days: PlanDay[] = [
      makeDay(0, false),
      makeDay(1, false),
      makeDay(2, false),
      makeDay(3, false),
      makeDay(4, false),
    ];
    const result = sequenceWeek(days);
    expect(result).toHaveLength(5);
    for (const day of result) {
      expect(day.prescription?.hardDay ?? false).toBe(false);
    }
    // dayIndex values still match positions
    result.forEach((day, i) => {
      expect(day.dayIndex).toBe(i);
    });
  });
});
