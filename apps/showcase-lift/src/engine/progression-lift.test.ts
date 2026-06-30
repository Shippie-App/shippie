import { describe, it, expect } from 'bun:test';
import { getLiftDayTargets } from './progression-lift.ts';

const now = new Date('2026-06-24T00:00:00.000Z');

// A recent timestamp — within the stale-gap window (< 10 days ago).
const recentDate = '2026-06-22T10:00:00.000Z';

// A stale timestamp — beyond the stale-gap window (> 10 days ago).
const staleDate = '2026-06-10T10:00:00.000Z';

describe('getLiftDayTargets', () => {
  describe('empty history', () => {
    it('returns action="hold" when there is no history', () => {
      const result = getLiftDayTargets([], {}, now);
      expect(result.action).toBe('hold');
    });

    it('returns recommendedWeight=0 when there is no history', () => {
      const result = getLiftDayTargets([], {}, now);
      expect(result.recommendedWeight).toBe(0);
    });

    it('returns default targetSets=3 when planDay has no targetSets', () => {
      const result = getLiftDayTargets([], {}, now);
      expect(result.targetSets).toBe(3);
    });

    it('returns default targetReps=8 when planDay has no targetReps', () => {
      const result = getLiftDayTargets([], {}, now);
      expect(result.targetReps).toBe(8);
    });

    it('includes a non-empty reason string', () => {
      const result = getLiftDayTargets([], {}, now);
      expect(result.reason.length).toBeGreaterThan(0);
    });
  });

  describe('custom planDay sets/reps', () => {
    it('uses planDay.targetSets when provided', () => {
      const result = getLiftDayTargets([], { targetSets: 5 }, now);
      expect(result.targetSets).toBe(5);
    });

    it('uses planDay.targetReps when provided', () => {
      const result = getLiftDayTargets([], { targetReps: 5 }, now);
      expect(result.targetReps).toBe(5);
    });

    it('returns targetSets=5 and targetReps=5 when both are set in planDay', () => {
      const result = getLiftDayTargets([], { targetSets: 5, targetReps: 5 }, now);
      expect(result.targetSets).toBe(5);
      expect(result.targetReps).toBe(5);
    });

    it('passes through planDay targets even when history exists', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 5, completed_at: recentDate },
            { weight: 60, reps: 5, completed_at: recentDate },
            { weight: 60, reps: 5, completed_at: recentDate },
            { weight: 60, reps: 5, completed_at: recentDate },
            { weight: 60, reps: 5, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, { targetSets: 5, targetReps: 5 }, now);
      expect(result.targetSets).toBe(5);
      expect(result.targetReps).toBe(5);
    });

    it('treats null targetSets as "use default"', () => {
      const result = getLiftDayTargets([], { targetSets: null }, now);
      expect(result.targetSets).toBe(3);
    });

    it('treats null targetReps as "use default"', () => {
      const result = getLiftDayTargets([], { targetReps: null }, now);
      expect(result.targetReps).toBe(8);
    });
  });

  describe('history with all reps hit → advance', () => {
    it('returns action="advance" when 3×8 at 60 kg were all completed', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.action).toBe('advance');
    });

    it('recommends a weight greater than 60 kg after hitting 3×8', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.recommendedWeight).toBeGreaterThan(60);
    });

    it('advances by the default 2.5 kg increment', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.recommendedWeight).toBe(62.5);
    });

    it('respects a custom increment', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 100, reps: 8, completed_at: recentDate },
            { weight: 100, reps: 8, completed_at: recentDate },
            { weight: 100, reps: 8, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now, 5);
      expect(result.recommendedWeight).toBe(105);
    });

    it('uses the most recent session (last element) when multiple sessions exist', () => {
      // Older session: reps missed; newer session: all hit — should advance.
      const history = [
        {
          startedAt: '2026-06-15T10:00:00.000Z',
          sets: [
            { weight: 60, reps: 5, completed_at: '2026-06-15T10:00:00.000Z' },
            { weight: 60, reps: 5, completed_at: '2026-06-15T10:00:00.000Z' },
          ],
        },
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.action).toBe('advance');
    });
  });

  describe('history with reps missed → hold', () => {
    it('returns action="hold" when the last set fell short of the rep target', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 5, completed_at: recentDate }, // missed
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.action).toBe('hold');
    });

    it('recommends the same weight (no advance) on a hold', () => {
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 5, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.recommendedWeight).toBe(60);
    });

    it('holds when fewer sets were logged than the target', () => {
      // Only 2 sets completed vs target 3.
      const history = [
        {
          startedAt: recentDate,
          sets: [
            { weight: 60, reps: 8, completed_at: recentDate },
            { weight: 60, reps: 8, completed_at: recentDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.action).toBe('hold');
    });
  });

  describe('long gap since last session → repeat', () => {
    it('returns action="repeat" when the last session was more than 10 days ago', () => {
      const history = [
        {
          startedAt: staleDate, // 14 days before now
          sets: [
            { weight: 80, reps: 8, completed_at: staleDate },
            { weight: 80, reps: 8, completed_at: staleDate },
            { weight: 80, reps: 8, completed_at: staleDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.action).toBe('repeat');
    });

    it('repeats the last working weight on a stale-gap session', () => {
      const history = [
        {
          startedAt: staleDate,
          sets: [
            { weight: 80, reps: 8, completed_at: staleDate },
            { weight: 80, reps: 8, completed_at: staleDate },
            { weight: 80, reps: 8, completed_at: staleDate },
          ],
        },
      ];
      const result = getLiftDayTargets(history, {}, now);
      expect(result.recommendedWeight).toBe(80);
    });

    it('does NOT repeat when gap is exactly 10 days', () => {
      // staleDate is 10 days before recentDate+2d; craft exactly 10-day gap.
      const tenDaysAgo = '2026-06-14T00:00:00.000Z'; // exactly 10 days before now
      const history = [
        {
          startedAt: tenDaysAgo,
          sets: [
            { weight: 70, reps: 8, completed_at: tenDaysAgo },
            { weight: 70, reps: 8, completed_at: tenDaysAgo },
            { weight: 70, reps: 8, completed_at: tenDaysAgo },
          ],
        },
      ];
      // 10 days is NOT > 10, so should advance (all reps hit) or hold — not repeat.
      const result = getLiftDayTargets(history, {}, now);
      expect(result.action).not.toBe('repeat');
    });
  });
});
