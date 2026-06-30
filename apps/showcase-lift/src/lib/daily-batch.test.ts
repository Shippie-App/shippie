/**
 * Tests for daily-batch.ts
 *
 * The batch is tested with mocked DB — injected `now` strings so everything
 * is deterministic. Pure helper paths exercised without DB.
 */
import { describe, expect, it, mock, beforeEach } from 'bun:test';
import { batchShouldRun, markBatchRan, LAST_BATCH_KEY, runDailyBatch } from './daily-batch.ts';
import type { DailyBatchInput } from './daily-batch.ts';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const FIXED_NOW = '2026-06-25T09:00:00.000Z';
const FIXED_DATE = '2026-06-25';

// Minimal mock DB
function makeMockDb(workouts: unknown[] = [], sets: unknown[] = [], metrics: unknown[] = []) {
  return {
    query: async (table: string, opts?: { where?: Record<string, unknown>; orderBy?: unknown; limit?: number }) => {
      if (table === 'workouts') return workouts;
      if (table === 'workout_steps') return [];
      if (table === 'sets') return sets;
      if (table === 'session_metrics') {
        // Filter by workout_id if provided
        const filter = opts?.where?.workout_id;
        if (filter) return metrics.filter((m: any) => m.workout_id === filter);
        return metrics;
      }
      if (table === 'readiness_log') return [];
      return [];
    },
    insert: async () => {},
    update: async () => {},
    delete: async () => {},
    create: async () => {},
  } as unknown as import('@shippie/local-runtime-contract').ShippieLocalDb;
}

function makeInput(overrides: Partial<DailyBatchInput> = {}): DailyBatchInput {
  return {
    db: makeMockDb(),
    now: FIXED_NOW,
    readinessStoreJson: null,
    todayModality: 'lift',
    todayTitle: 'Lower body · Strength',
    plannedPerSport: { lift: 3, run: 2 },
    sevenDayLoadDelta: null,
    isDeloadWeek: false,
    ...overrides,
  };
}

// ─── batchShouldRun / markBatchRan ───────────────────────────────────────────

describe('batchShouldRun', () => {
  // Note: localStorage is not available in bun test environment, so these
  // test the graceful fallback (always true when localStorage throws).
  it('returns true when last batch date differs from today', () => {
    // In test env localStorage may throw or return null — both → true
    const result = batchShouldRun(FIXED_DATE);
    expect(typeof result).toBe('boolean');
    // Should be true because we haven't set it
    expect(result).toBe(true);
  });

  it('markBatchRan does not throw in non-browser env', () => {
    expect(() => markBatchRan(FIXED_DATE)).not.toThrow();
  });
});

// ─── runDailyBatch — no-data scenario ────────────────────────────────────────

describe('runDailyBatch — empty history', () => {
  it('returns valid output with no workout data', async () => {
    const output = await runDailyBatch(makeInput());
    expect(output.date).toBe(FIXED_DATE);
    expect(output.morningBrief).toBeTruthy();
    expect(output.nightlyRecap).toBeTruthy();
    expect(Array.isArray(output.perSport)).toBe(true);
    expect(output.footer).toBeDefined();
    expect(typeof output.hasAdaptation).toBe('boolean');
  });

  it('morningBrief never leaks health terms', async () => {
    const output = await runDailyBatch(makeInput());
    // Substring check for non-AI words; whole-word check for 'AI'
    const forbiddenSubstrings = ['sleep', 'cycle', 'nutrition', 'medical', 'algorithm', 'caffeine'];
    for (const word of forbiddenSubstrings) {
      expect(output.morningBrief.toLowerCase()).not.toContain(word.toLowerCase());
    }
    expect(/\bAI\b/i.test(output.morningBrief)).toBe(false);
  });

  it('nightlyRecap never leaks health terms', async () => {
    const output = await runDailyBatch(makeInput());
    const forbiddenSubstrings = ['sleep', 'cycle', 'nutrition', 'medical', 'algorithm', 'caffeine'];
    for (const word of forbiddenSubstrings) {
      expect(output.nightlyRecap.toLowerCase()).not.toContain(word.toLowerCase());
    }
    expect(/\bAI\b/i.test(output.nightlyRecap)).toBe(false);
  });

  it('perSport has at least one row (default Strength) when no data', async () => {
    const output = await runDailyBatch(makeInput({ plannedPerSport: {} }));
    expect(output.perSport.length).toBeGreaterThanOrEqual(1);
  });

  it('footer has readiness score as null when no signals', async () => {
    const output = await runDailyBatch(makeInput({ readinessStoreJson: null }));
    expect(output.footer.readinessScore).toBeNull();
    expect(output.footer.readinessBand).toBe('unknown');
  });

  it('footer kgMoved and kmCardio are 0 with no data', async () => {
    const output = await runDailyBatch(makeInput());
    expect(output.footer.kgMoved).toBe(0);
    expect(output.footer.kmCardio).toBe(0);
  });
});

// ─── runDailyBatch — with workout data ────────────────────────────────────────

describe('runDailyBatch — with workout history', () => {
  it('counts strength sessions in the current week', async () => {
    // A completed lift workout within this week (Monday of Jun 25 week = Jun 23)
    const thisWeekWorkout = {
      id: 'w1',
      started_at: '2026-06-24T10:00:00.000Z',
      completed_at: '2026-06-24T11:00:00.000Z',
      modality: 'lift',
      template_id: null,
      source: 'manual',
      notes: null,
    };
    const mockSets = [
      { id: 's1', step_id: 'step1', workout_id: 'w1', weight: 100, reps: 5, set_type: 'working', set_index: 0, rpe: null, completed_at: '2026-06-24T10:30:00.000Z' },
      { id: 's2', step_id: 'step1', workout_id: 'w1', weight: 100, reps: 5, set_type: 'working', set_index: 1, rpe: null, completed_at: '2026-06-24T10:35:00.000Z' },
    ];

    // Mock DB that returns the workout and sets
    const db = {
      query: async (table: string, opts?: { where?: Record<string, unknown> }) => {
        if (table === 'workouts') return [thisWeekWorkout];
        if (table === 'workout_steps') return [{ id: 'step1', workout_id: 'w1', exercise_id: 'ex1', variant_id: null, order_index: 0, template_step_id: null }];
        if (table === 'sets') {
          const stepId = opts?.where?.step_id;
          if (stepId === 'step1') return mockSets;
          return [];
        }
        if (table === 'session_metrics') return [];
        if (table === 'readiness_log') return [];
        return [];
      },
      insert: async () => {},
      update: async () => {},
      delete: async () => {},
      create: async () => {},
    } as unknown as import('@shippie/local-runtime-contract').ShippieLocalDb;

    const output = await runDailyBatch(makeInput({ db, plannedPerSport: { lift: 3 } }));

    // Should show Strength row
    const strengthRow = output.perSport.find((r) => r.sport === 'lift');
    expect(strengthRow).toBeDefined();
    expect(strengthRow!.sessionsDone).toBe(1);
  });

  it('kgMoved reflects tonnage from this week', async () => {
    const thisWeekWorkout = {
      id: 'w1',
      started_at: '2026-06-24T10:00:00.000Z',
      completed_at: '2026-06-24T11:00:00.000Z',
      modality: 'lift',
      template_id: null,
      source: 'manual',
      notes: null,
    };
    // 3 sets × 100kg × 5 reps = 1500 kg total
    const mockSets = Array.from({ length: 3 }, (_, i) => ({
      id: `s${i}`,
      step_id: 'step1',
      workout_id: 'w1',
      weight: 100,
      reps: 5,
      set_type: 'working',
      set_index: i,
      rpe: null,
      completed_at: '2026-06-24T10:30:00.000Z',
    }));

    const db = {
      query: async (table: string, opts?: { where?: Record<string, unknown> }) => {
        if (table === 'workouts') return [thisWeekWorkout];
        if (table === 'workout_steps') return [{ id: 'step1', workout_id: 'w1', exercise_id: 'ex1', variant_id: null, order_index: 0 }];
        if (table === 'sets') {
          const stepId = opts?.where?.step_id;
          if (stepId === 'step1') return mockSets;
          return [];
        }
        if (table === 'session_metrics') return [];
        if (table === 'readiness_log') return [];
        return [];
      },
      insert: async () => {},
      update: async () => {},
      delete: async () => {},
      create: async () => {},
    } as unknown as import('@shippie/local-runtime-contract').ShippieLocalDb;

    const output = await runDailyBatch(makeInput({ db, plannedPerSport: { lift: 3 } }));
    // kgMoved is acute tonnage (7-day window) = 1500 from these sets
    expect(output.footer.kgMoved).toBeGreaterThan(0);
  });
});

// ─── runDailyBatch — planned sport display ───────────────────────────────────

describe('runDailyBatch — per-sport planned display', () => {
  it('shows only sports with planned sessions or history', async () => {
    const output = await runDailyBatch(makeInput({ plannedPerSport: { lift: 3 } }));
    // Only lift should appear (run has 0 planned and 0 done)
    const sportLabels = output.perSport.map((r) => r.sport);
    expect(sportLabels).toContain('lift');
    expect(sportLabels).not.toContain('swim');
  });

  it('perSport rows include barFraction between 0 and 1', async () => {
    const output = await runDailyBatch(makeInput({ plannedPerSport: { lift: 3, run: 2 } }));
    for (const row of output.perSport) {
      expect(row.barFraction).toBeGreaterThanOrEqual(0);
      expect(row.barFraction).toBeLessThanOrEqual(1);
    }
  });

  it('colorVar matches expected sport colors', async () => {
    const output = await runDailyBatch(makeInput({ plannedPerSport: { lift: 3, run: 2, swim: 1 } }));
    const byModality = new Map(output.perSport.map((r) => [r.sport, r]));
    if (byModality.has('lift')) expect(byModality.get('lift')!.colorVar).toContain('accent');
    if (byModality.has('run')) expect(byModality.get('run')!.colorVar).toContain('run');
    if (byModality.has('swim')) expect(byModality.get('swim')!.colorVar).toContain('swim');
  });
});

// ─── Force-recompute: completed session shows in aggregates immediately ───────

describe('runDailyBatch — just-completed session reflects immediately', () => {
  /**
   * Simulates the scenario where a user completes a session TODAY and then
   * recomputeBatch is called (bypassing the once-per-day guard).
   * The session should appear in the per-sport count and footer stats.
   */
  it('lift session completed today appears in sessionsDone and kgMoved', async () => {
    // "Today" is FIXED_NOW = 2026-06-25T09:00:00.000Z (Wednesday)
    // Week start (Monday) = 2026-06-23
    const justCompletedWorkout = {
      id: 'w-fresh',
      started_at: '2026-06-25T08:00:00.000Z',
      completed_at: '2026-06-25T09:00:00.000Z', // completed earlier today
      modality: 'lift',
      template_id: null,
      source: 'manual',
      notes: null,
    };
    // 5 working sets × 80 kg × 8 reps = 3200 kg tonnage
    const freshSets = Array.from({ length: 5 }, (_, i) => ({
      id: `sf${i}`,
      step_id: 'step-fresh',
      workout_id: 'w-fresh',
      weight: 80,
      reps: 8,
      set_type: 'working',
      set_index: i,
      rpe: null,
      completed_at: '2026-06-25T08:30:00.000Z',
    }));

    const db = {
      query: async (table: string, opts?: { where?: Record<string, unknown> }) => {
        if (table === 'workouts') return [justCompletedWorkout];
        if (table === 'workout_steps') return [{ id: 'step-fresh', workout_id: 'w-fresh', exercise_id: 'ex1', variant_id: null, order_index: 0 }];
        if (table === 'sets') {
          const stepId = opts?.where?.step_id;
          if (stepId === 'step-fresh') return freshSets;
          return [];
        }
        if (table === 'session_metrics') return [];
        if (table === 'readiness_log') return [];
        return [];
      },
      insert: async () => {},
      update: async () => {},
      delete: async () => {},
      create: async () => {},
    } as unknown as import('@shippie/local-runtime-contract').ShippieLocalDb;

    const output = await runDailyBatch(makeInput({ db, plannedPerSport: { lift: 3 } }));

    // Session should appear in per-sport aggregate
    const strengthRow = output.perSport.find((r) => r.sport === 'lift');
    expect(strengthRow).toBeDefined();
    expect(strengthRow!.sessionsDone).toBe(1);
    expect(strengthRow!.barDim).toBe(false); // bar is NOT dimmed when sessions > 0

    // Footer should reflect the tonnage
    expect(output.footer.kgMoved).toBeGreaterThan(0);
  });

  it('run session completed today appears in sessionsDone and kmCardio', async () => {
    const justCompletedRun = {
      id: 'w-run',
      started_at: '2026-06-25T07:00:00.000Z',
      completed_at: '2026-06-25T07:45:00.000Z',
      modality: 'run',
      template_id: null,
      source: 'manual',
      notes: null,
    };
    const runMetrics = {
      workout_id: 'w-run',
      distance_m: 5000, // 5 km run
      duration_s: 2700,
      avg_pace_secs_per_km: 540,
      laps: 1,
    };

    const db = {
      query: async (table: string, opts?: { where?: Record<string, unknown> }) => {
        if (table === 'workouts') return [justCompletedRun];
        if (table === 'workout_steps') return [];
        if (table === 'sets') return [];
        if (table === 'session_metrics') {
          const filter = opts?.where?.workout_id;
          if (filter === 'w-run') return [runMetrics];
          return [];
        }
        if (table === 'readiness_log') return [];
        return [];
      },
      insert: async () => {},
      update: async () => {},
      delete: async () => {},
      create: async () => {},
    } as unknown as import('@shippie/local-runtime-contract').ShippieLocalDb;

    const output = await runDailyBatch(makeInput({ db, plannedPerSport: { run: 2 } }));

    const runRow = output.perSport.find((r) => r.sport === 'run');
    expect(runRow).toBeDefined();
    expect(runRow!.sessionsDone).toBe(1);

    // kmCardio footer should reflect the run distance
    expect(output.footer.kmCardio).toBeCloseTo(5, 1);
  });

  it('runDailyBatch is unguarded — direct call always recomputes (force path)', async () => {
    // The once-per-day guard (batchShouldRun / markBatchRan) lives OUTSIDE runDailyBatch.
    // Calling runDailyBatch directly (as recomputeBatch does) ALWAYS runs the computation,
    // regardless of what markBatchRan recorded.
    //
    // In the test environment localStorage is unavailable so markBatchRan is a no-op and
    // batchShouldRun returns true (graceful fallback). We verify the key design property:
    // runDailyBatch itself contains no guard — it computes fresh data every invocation.
    const freshWorkout = {
      id: 'w-force',
      started_at: '2026-06-25T06:00:00.000Z',
      completed_at: '2026-06-25T06:30:00.000Z',
      modality: 'lift',
      template_id: null,
      source: 'manual',
      notes: null,
    };
    const db = {
      query: async (table: string, opts?: { where?: Record<string, unknown> }) => {
        if (table === 'workouts') return [freshWorkout];
        if (table === 'workout_steps') return [];
        if (table === 'sets') return [];
        if (table === 'session_metrics') return [];
        if (table === 'readiness_log') return [];
        return [];
      },
      insert: async () => {},
      update: async () => {},
      delete: async () => {},
      create: async () => {},
    } as unknown as import('@shippie/local-runtime-contract').ShippieLocalDb;

    // Call runDailyBatch twice — simulating: (1) morning auto-run, (2) post-session force-recompute.
    // Both calls must return data reflecting the current DB state.
    const output1 = await runDailyBatch(makeInput({ db, plannedPerSport: { lift: 3 } }));
    const output2 = await runDailyBatch(makeInput({ db, plannedPerSport: { lift: 3 } }));

    for (const output of [output1, output2]) {
      const strengthRow = output.perSport.find((r) => r.sport === 'lift');
      expect(strengthRow).toBeDefined();
      // The just-completed session must appear — no guard blocked the recomputation.
      expect(strengthRow!.sessionsDone).toBe(1);
    }

    // markBatchRan / batchShouldRun are guards on the CALLER (lift-state.tsx auto-trigger),
    // not on runDailyBatch itself. This is the contract that makes recomputeBatch safe.
    // In a browser: markBatchRan(today) → batchShouldRun(today) === false (guard blocks
    // the next auto-trigger). But runDailyBatch still runs when called directly.
    markBatchRan(FIXED_DATE);
    // In test env localStorage unavailable so batchShouldRun returns true (graceful fallback).
    // In a real browser it would return false. Either way, runDailyBatch is unaffected.
    const output3 = await runDailyBatch(makeInput({ db, plannedPerSport: { lift: 3 } }));
    const strengthRow3 = output3.perSport.find((r) => r.sport === 'lift');
    expect(strengthRow3).toBeDefined();
    expect(strengthRow3!.sessionsDone).toBe(1);
  });
});

// ─── Adaptation flag ─────────────────────────────────────────────────────────

describe('runDailyBatch — hasAdaptation', () => {
  it('true when sevenDayLoadDelta >= 0.18', async () => {
    const output = await runDailyBatch(makeInput({ sevenDayLoadDelta: 0.2 }));
    expect(output.hasAdaptation).toBe(true);
  });

  it('false when sevenDayLoadDelta is null and no caution readiness', async () => {
    const output = await runDailyBatch(makeInput({ sevenDayLoadDelta: null, readinessStoreJson: null }));
    // readiness = unknown (no signals) → not 'caution', sevenDayLoadDelta null
    expect(output.hasAdaptation).toBe(false);
  });

  it('result date matches injected now', async () => {
    const output = await runDailyBatch(makeInput({ now: '2026-01-15T08:00:00.000Z' }));
    expect(output.date).toBe('2026-01-15');
  });
});
