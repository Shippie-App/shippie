import { describe, it, expect } from 'bun:test';
import { getCardioDayTargets } from './progression-cardio.ts';
import type { Zone } from './types.ts';

// Helper to build a CardioSession fixture.
function makeSession(
  sport: string,
  distanceM: number,
  durationS: number,
  zone: Zone = 2,
  completedAt = '2026-06-20T10:00:00.000Z',
) {
  return { sport, distanceM, durationS, zone, completedAt };
}

describe('getCardioDayTargets', () => {
  describe('empty history, week 1, Z2, baseWeeklyVolume=0', () => {
    it('returns a targetDurationS of approximately 1800s (30 min) per session', () => {
      // Default: 30 min × 3 days = 5400 s weekly; 5400 / 3 days = 1800 s.
      const result = getCardioDayTargets([], 'run', 2, 1, 0);
      expect(result.targetDurationS).toBe(1800);
    });

    it('returns targetDistanceM=null when there is no pace history', () => {
      const result = getCardioDayTargets([], 'run', 2, 1, 0);
      expect(result.targetDistanceM).toBeNull();
    });
  });

  describe('zone pass-through', () => {
    it('targetZone equals the zone parameter for Z1', () => {
      const result = getCardioDayTargets([], 'run', 1, 1, 0);
      expect(result.targetZone).toBe(1);
    });

    it('targetZone equals the zone parameter for Z2', () => {
      const result = getCardioDayTargets([], 'run', 2, 1, 0);
      expect(result.targetZone).toBe(2);
    });

    it('targetZone equals the zone parameter for Z3', () => {
      const result = getCardioDayTargets([], 'run', 3, 1, 0);
      expect(result.targetZone).toBe(3);
    });

    it('targetZone equals the zone parameter for Z5', () => {
      const result = getCardioDayTargets([], 'run', 5, 1, 0);
      expect(result.targetZone).toBe(5);
    });
  });

  describe('weekly volume ramp ≤10%', () => {
    it('week 2 targetDurationS is no more than 110% of week 1 targetDurationS', () => {
      const week1 = getCardioDayTargets([], 'run', 2, 1, 0);
      const week2 = getCardioDayTargets([], 'run', 2, 2, 0);

      const week1Duration = week1.targetDurationS ?? 0;
      const week2Duration = week2.targetDurationS ?? 0;

      expect(week2Duration).toBeLessThanOrEqual(Math.round(week1Duration * 1.1) + 1);
    });

    it('week 2 duration is greater than week 1 duration (ramp is applied)', () => {
      const week1 = getCardioDayTargets([], 'run', 2, 1, 0);
      const week2 = getCardioDayTargets([], 'run', 2, 2, 0);
      expect(week2.targetDurationS).toBeGreaterThan(week1.targetDurationS ?? 0);
    });

    it('week 4 duration is ≤140% of week 1 duration (cumulative 3×10% ramp)', () => {
      const week1 = getCardioDayTargets([], 'run', 2, 1, 0);
      const week4 = getCardioDayTargets([], 'run', 2, 4, 0);

      const week1Duration = week1.targetDurationS ?? 0;
      const week4Duration = week4.targetDurationS ?? 0;

      // Week 4 ramp factor = 1 + (4-1)*0.1 = 1.3; allow a 1s rounding margin.
      expect(week4Duration).toBeLessThanOrEqual(Math.round(week1Duration * 1.3) + 1);
    });
  });

  describe('hard sessions (Z3+) are shorter than Z2 sessions', () => {
    it('Z3 targetDurationS < Z2 targetDurationS for the same week and base volume', () => {
      const z2 = getCardioDayTargets([], 'run', 2, 1, 0);
      const z3 = getCardioDayTargets([], 'run', 3, 1, 0);
      expect(z3.targetDurationS).toBeLessThan(z2.targetDurationS ?? Infinity);
    });

    it('Z4 targetDurationS < Z2 targetDurationS', () => {
      const z2 = getCardioDayTargets([], 'run', 2, 1, 0);
      const z4 = getCardioDayTargets([], 'run', 4, 1, 0);
      expect(z4.targetDurationS).toBeLessThan(z2.targetDurationS ?? Infinity);
    });

    it('Z3 targetDurationS is approximately 60% of the Z2 easy duration', () => {
      const z2 = getCardioDayTargets([], 'run', 2, 1, 0);
      const z3 = getCardioDayTargets([], 'run', 3, 1, 0);

      const z2Duration = z2.targetDurationS ?? 0;
      const expected = Math.round(z2Duration * 0.6);

      expect(z3.targetDurationS).toBe(expected);
    });
  });

  describe('session cap at 10800s (3 hours)', () => {
    it('targetDurationS is at most 10800s for a very high baseWeeklyVolume on Z2', () => {
      const result = getCardioDayTargets([], 'run', 2, 1, 900_000);
      expect(result.targetDurationS).toBeLessThanOrEqual(10_800);
    });

    it('targetDurationS is at most 10800s for a very high baseWeeklyVolume on Z3', () => {
      const result = getCardioDayTargets([], 'run', 3, 1, 900_000);
      expect(result.targetDurationS).toBeLessThanOrEqual(10_800);
    });

    it('caps at exactly 10800s (not below) for an unreasonably large base volume', () => {
      const result = getCardioDayTargets([], 'run', 2, 1, 900_000);
      expect(result.targetDurationS).toBe(10_800);
    });
  });

  describe('distance scaling from session history', () => {
    it('targetDistanceM is not null when matching sport sessions exist', () => {
      const sessions = [makeSession('run', 5000, 1500, 2)];
      const result = getCardioDayTargets(sessions, 'run', 2, 1, 0);
      expect(result.targetDistanceM).not.toBeNull();
    });

    it('targetDistanceM is null when sessions exist but for a different sport', () => {
      const sessions = [makeSession('ride', 20_000, 3600, 2)];
      const result = getCardioDayTargets(sessions, 'run', 2, 1, 0);
      expect(result.targetDistanceM).toBeNull();
    });

    it('scales distance from pace correctly (5000m in 1500s → ~3.33m/s)', () => {
      // pace = 5000/1500 ≈ 3.333 m/s; targetDurationS for week1 Z2 = 1800s
      // expected distance = round(3.333 * 1800) = round(6000) = 6000
      const sessions = [makeSession('run', 5000, 1500, 2)];
      const result = getCardioDayTargets(sessions, 'run', 2, 1, 0);
      expect(result.targetDistanceM).toBe(6000);
    });

    it('ignores sessions with distanceM=0 for pace calculation', () => {
      const sessions = [makeSession('run', 0, 1800, 2)];
      const result = getCardioDayTargets(sessions, 'run', 2, 1, 0);
      expect(result.targetDistanceM).toBeNull();
    });

    it('ignores sessions with durationS=0 for pace calculation', () => {
      const sessions = [makeSession('run', 5000, 0, 2)];
      const result = getCardioDayTargets(sessions, 'run', 2, 1, 0);
      expect(result.targetDistanceM).toBeNull();
    });

    it('uses up to the last 5 sessions for pace averaging', () => {
      // 6 sessions: first 5 at 4 m/s, last (6th) at 2 m/s.
      // Only the last 5 should be used — 5 sessions all at 4 m/s → avg = 4 m/s.
      const fast = makeSession('run', 4000, 1000, 2, '2026-06-18T10:00:00.000Z');
      const slow = makeSession('run', 2000, 1000, 2, '2026-06-20T10:00:00.000Z');
      const sessions = [
        makeSession('run', 4000, 1000, 2, '2026-06-13T10:00:00.000Z'), // oldest — should be excluded
        fast,
        fast,
        fast,
        fast,
        slow, // newest: pace = 2 m/s
      ];
      // Last 5: [fast, fast, fast, fast, slow] → avg pace = (4+4+4+4+2)/5 = 3.6 m/s
      // targetDurationS = 1800; expected = round(3.6 * 1800) = 6480
      const result = getCardioDayTargets(sessions, 'run', 2, 1, 0);
      expect(result.targetDistanceM).toBe(6480);
    });
  });

  describe('note field', () => {
    it('returns a non-empty note string', () => {
      const result = getCardioDayTargets([], 'run', 2, 1, 0);
      expect(typeof result.note).toBe('string');
      expect(result.note.length).toBeGreaterThan(0);
    });

    it('note includes the week number', () => {
      const result = getCardioDayTargets([], 'run', 2, 3, 0);
      expect(result.note).toContain('Week 3');
    });

    it('note for a hard session mentions threshold work', () => {
      const result = getCardioDayTargets([], 'run', 3, 1, 0);
      expect(result.note.toLowerCase()).toContain('threshold');
    });

    it('note for an easy session mentions aerobic base', () => {
      const result = getCardioDayTargets([], 'run', 2, 1, 0);
      expect(result.note.toLowerCase()).toContain('aerobic');
    });
  });
});
