import { describe, it, expect } from 'bun:test';
import { buildPeriodization } from './periodization.ts';
import { getBlockTemplate } from './block-templates.ts';
import type { BlockDescriptor } from './block-templates.ts';

// ---------------------------------------------------------------------------
// Helper — make a minimal BlockDescriptor without calling getBlockTemplate
// ---------------------------------------------------------------------------

const makeDescriptor = (weeks: number): BlockDescriptor => ({
  name: 'Test',
  blockLengthWeeks: weeks,
  weeklyPattern: [],
});

// ---------------------------------------------------------------------------
// Array length
// ---------------------------------------------------------------------------

describe('buildPeriodization — array length', () => {
  it('returns one entry per week in the block', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result.length).toBe(8);
  });

  it('12-week block returns 12 entries', () => {
    const result = buildPeriodization(makeDescriptor(12));
    expect(result.length).toBe(12);
  });

  it('1-week block returns 1 entry (edge case)', () => {
    const result = buildPeriodization(makeDescriptor(1));
    expect(result.length).toBe(1);
  });

  it('array length equals descriptor.blockLengthWeeks for arbitrary values', () => {
    for (const weeks of [4, 6, 8, 10, 12, 16]) {
      const result = buildPeriodization(makeDescriptor(weeks));
      expect(result.length).toBe(weeks);
    }
  });
});

// ---------------------------------------------------------------------------
// weekIndex values
// ---------------------------------------------------------------------------

describe('buildPeriodization — weekIndex', () => {
  it('weekIndex values are 0-based and sequential', () => {
    const result = buildPeriodization(makeDescriptor(8));
    result.forEach((week, i) => {
      expect(week.weekIndex).toBe(i);
    });
  });
});

// ---------------------------------------------------------------------------
// Deload placement
// ---------------------------------------------------------------------------

describe('buildPeriodization — deload weeks', () => {
  it('week 4 (weekIndex=3) is a deload', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[3]!.isDeload).toBe(true);
  });

  it('week 4 deload has load_pct=60', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[3]!.load_pct).toBe(60);
  });

  it('week 8 (weekIndex=7) is a deload', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[7]!.isDeload).toBe(true);
  });

  it('week 8 deload has load_pct=60', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[7]!.load_pct).toBe(60);
  });

  it('12-week block has 3 deloads at weekIndex=3, 7, 11', () => {
    const result = buildPeriodization(makeDescriptor(12));
    const deloadIndices = result
      .filter((w) => w.isDeload)
      .map((w) => w.weekIndex);
    expect(deloadIndices).toEqual([3, 7, 11]);
  });

  it('isDeload=true always corresponds to load_pct=60', () => {
    const result = buildPeriodization(makeDescriptor(12));
    for (const week of result) {
      if (week.isDeload) {
        expect(week.load_pct).toBe(60);
      }
    }
  });

  it('non-deload weeks never have load_pct=60', () => {
    const result = buildPeriodization(makeDescriptor(12));
    for (const week of result) {
      if (!week.isDeload) {
        expect(week.load_pct).not.toBe(60);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Cycle 1 load percentages (weeks 1-3, weekIndex 0-2)
// ---------------------------------------------------------------------------

describe('buildPeriodization — cycle 1 load ramp', () => {
  it('week 1 (weekIndex=0): load_pct=65', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[0]!.load_pct).toBe(65);
  });

  it('week 2 (weekIndex=1): load_pct=75', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[1]!.load_pct).toBe(75);
  });

  it('week 3 (weekIndex=2): load_pct=85', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[2]!.load_pct).toBe(85);
  });
});

// ---------------------------------------------------------------------------
// Cycle 2 load percentages (weeks 5-7, weekIndex 4-6)
// ---------------------------------------------------------------------------

describe('buildPeriodization — cycle 2 load ramp', () => {
  it('week 5 (weekIndex=4): load_pct=70', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[4]!.load_pct).toBe(70);
  });

  it('week 6 (weekIndex=5): load_pct=80', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[5]!.load_pct).toBe(80);
  });

  it('week 7 (weekIndex=6): load_pct=90', () => {
    const result = buildPeriodization(makeDescriptor(8));
    expect(result[6]!.load_pct).toBe(90);
  });
});

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

describe('buildPeriodization — labels', () => {
  it('first 4 weeks are labeled Build, Build, Peak, Deload', () => {
    const result = buildPeriodization(makeDescriptor(8));
    const firstFourLabels = result.slice(0, 4).map((w) => w.label);
    expect(firstFourLabels).toEqual(['Build', 'Build', 'Peak', 'Deload']);
  });

  it('second cycle repeats the same 4-label pattern', () => {
    const result = buildPeriodization(makeDescriptor(8));
    const secondCycleLabels = result.slice(4, 8).map((w) => w.label);
    expect(secondCycleLabels).toEqual(['Build', 'Build', 'Peak', 'Deload']);
  });

  it('deload weeks have label "Deload"', () => {
    const result = buildPeriodization(makeDescriptor(12));
    for (const week of result) {
      if (week.isDeload) {
        expect(week.label).toBe('Deload');
      }
    }
  });

  it('non-deload weeks never have label "Deload"', () => {
    const result = buildPeriodization(makeDescriptor(12));
    for (const week of result) {
      if (!week.isDeload) {
        expect(week.label).not.toBe('Deload');
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Integration: using getBlockTemplate to produce the descriptor
// ---------------------------------------------------------------------------

describe('buildPeriodization — with real BlockDescriptor from getBlockTemplate', () => {
  it('muscle 8-week block: returns 8 entries with deloads at weekIndex 3 and 7', () => {
    const descriptor = getBlockTemplate('muscle', 4, ['run']);
    const result = buildPeriodization(descriptor);
    expect(result.length).toBe(8);
    expect(result[3]!.isDeload).toBe(true);
    expect(result[7]!.isDeload).toBe(true);
  });

  it('strength 12-week block: returns 12 entries with 3 deloads', () => {
    const descriptor = getBlockTemplate('strength', 4, ['run']);
    const result = buildPeriodization(descriptor);
    expect(result.length).toBe(12);
    const deloads = result.filter((w) => w.isDeload);
    expect(deloads.length).toBe(3);
  });

  it('endurance 12-week block: load ramp is progressive across non-deload weeks', () => {
    const descriptor = getBlockTemplate('endurance', 4, ['run']);
    const result = buildPeriodization(descriptor);
    // Cycle 1: 65, 75, 85 then deload
    expect(result[0]!.load_pct).toBe(65);
    expect(result[1]!.load_pct).toBe(75);
    expect(result[2]!.load_pct).toBe(85);
    expect(result[3]!.load_pct).toBe(60);
    // Cycle 2: 70, 80, 90 then deload
    expect(result[4]!.load_pct).toBe(70);
    expect(result[5]!.load_pct).toBe(80);
    expect(result[6]!.load_pct).toBe(90);
    expect(result[7]!.load_pct).toBe(60);
  });
});
