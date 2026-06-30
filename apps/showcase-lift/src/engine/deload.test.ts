import { describe, it, expect } from 'bun:test';
import { shouldDeload } from './deload.ts';
import type { StrainResult } from '../utils/strain.ts';

// ---------------------------------------------------------------------------
// Shared strain fixtures
// ---------------------------------------------------------------------------

const fatigueStrain: StrainResult = {
  recentTonnage: 1000,
  priorTonnage: 800,
  ratio: 1.25,
  recommendDeload: true,
  reason: 'high',
  honest: true,
};

const dishonestStrain: StrainResult = {
  ...fatigueStrain,
  honest: false,
};

// ---------------------------------------------------------------------------
// shouldDeload
// ---------------------------------------------------------------------------

describe('shouldDeload', () => {
  // Scheduled cadence (default every 4 weeks)
  it('week 4 → deload=true, reason="scheduled"', () => {
    const result = shouldDeload(4, null);
    expect(result.deload).toBe(true);
    expect(result.reason).toBe('scheduled');
    expect(result.weekNumber).toBe(4);
  });

  it('week 8 → deload=true, reason="scheduled"', () => {
    const result = shouldDeload(8, null);
    expect(result.deload).toBe(true);
    expect(result.reason).toBe('scheduled');
    expect(result.weekNumber).toBe(8);
  });

  it('week 1 → deload=false, reason="none" (no strain signal)', () => {
    const result = shouldDeload(1, null);
    expect(result.deload).toBe(false);
    expect(result.reason).toBe('none');
    expect(result.weekNumber).toBe(1);
  });

  it('week 0 → deload=false, reason="none" (start, never deload)', () => {
    const result = shouldDeload(0, null);
    expect(result.deload).toBe(false);
    expect(result.reason).toBe('none');
    expect(result.weekNumber).toBe(0);
  });

  // Fatigue-driven deload
  it('fatigue-driven: recommendDeload=true AND honest=true → deload=true, reason="fatigue"', () => {
    const result = shouldDeload(2, fatigueStrain);
    expect(result.deload).toBe(true);
    expect(result.reason).toBe('fatigue');
    expect(result.weekNumber).toBe(2);
  });

  it('dishonest fatigue: recommendDeload=true but honest=false → deload=false', () => {
    const result = shouldDeload(2, dishonestStrain);
    expect(result.deload).toBe(false);
    expect(result.reason).toBe('none');
  });

  // Custom cadence
  it('scheduleEveryNWeeks=6 → deload at week 6, not week 4', () => {
    const result = shouldDeload(6, null, 6);
    expect(result.deload).toBe(true);
    expect(result.reason).toBe('scheduled');
  });

  it('scheduleEveryNWeeks=6 → week 4 is NOT a deload', () => {
    const result = shouldDeload(4, null, 6);
    expect(result.deload).toBe(false);
    expect(result.reason).toBe('none');
  });

  // Scheduled wins over fatigue when both apply
  it('fatigue + scheduled same week → reason="scheduled" (scheduled wins)', () => {
    // week 4 is a scheduled deload; also pass a fatigue signal
    const result = shouldDeload(4, fatigueStrain);
    expect(result.deload).toBe(true);
    expect(result.reason).toBe('scheduled');
  });
});
