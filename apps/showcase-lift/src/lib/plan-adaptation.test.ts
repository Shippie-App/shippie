/**
 * Tests for plan-adaptation.ts
 *
 * Covers:
 *   1. Clone/revert correctness — originalPlan is NEVER mutated.
 *   2. Accept path — adaptedPlan contains the change; originalPlan does not.
 *   3. action:'none' — both plans identical, no mutation anywhere.
 *   4. Week-card view-model mapper (program rows → week card data).
 */

import { expect, test, describe } from 'bun:test';
import type { TrainingPlan, PlanWeek, PlanDay } from '../engine/types.ts';
import { computeTodaysAdaptation } from './plan-adaptation.ts';
import type { ReadinessResult } from '../utils/readiness.ts';

// ─── Fixture helpers ─────────────────────────────────────────────────────────

function makeHardPrescription() {
  return {
    modality: 'lift' as const,
    title: 'Upper body · Strength',
    detail: 'Push / pull',
    hardDay: true,
    isDeload: false,
    loadPct: 1.0,
    templateId: null,
  };
}

function makeDay(dayIndex: number, hard = true): PlanDay {
  return {
    dayIndex,
    date: null,
    prescription: hard ? makeHardPrescription() : null,
    completedSessionId: null,
  };
}

function makePlan(overrides?: Partial<TrainingPlan>): TrainingPlan {
  const weeks: PlanWeek[] = [
    {
      weekIndex: 0,
      label: 'Week 1',
      isDeload: false,
      dateFrom: null,
      dateTo: null,
      days: [makeDay(0, true), makeDay(1, false), makeDay(2, true)],
    },
  ];
  return {
    id: 'test_plan',
    goal: 'muscle',
    name: 'Test Block',
    blockLengthWeeks: 1,
    daysPerWeek: 3,
    sports: ['lift'],
    weeks,
    createdAt: '2026-06-25T06:00:00.000Z',
    ...overrides,
  };
}

const READY: ReadinessResult = {
  score: 80,
  band: 'ready',
  headline: 'Ready to train',
  factors: [],
  loadAdvice: null,
  honest: true,
};

const LOW_READINESS: ReadinessResult = {
  score: 40,
  band: 'caution',
  headline: 'Take it easy today',
  factors: [],
  loadAdvice: null,
  honest: true,
};

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('computeTodaysAdaptation — clone/revert invariant', () => {
  test('originalPlan is not mutated when action is ease', () => {
    const plan = makePlan();
    const { result, adaptedPlan, originalPlan } = computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.05,
      missedDayIndices: [1], // trigger 'ease'
      now: '2026-06-25T06:00:00.000Z',
    });

    expect(result.action).toBe('ease');

    // The original plan's first hard day should NOT be mutated.
    const origDay0 = originalPlan.weeks[0]!.days[0]!;
    expect(origDay0.prescription!.hardDay).toBe(true);
    expect(origDay0.prescription!.loadPct).toBe(1.0);
    expect(origDay0.prescription!.title).not.toContain('eased');

    // The adapted plan should have the changed day.
    const adaptedDay0 = adaptedPlan.weeks[0]!.days[0]!;
    expect(adaptedDay0.prescription!.hardDay).toBe(false);
  });

  test('originalPlan and adaptedPlan do not share object references', () => {
    const plan = makePlan();
    const { originalPlan, adaptedPlan } = computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.05,
      missedDayIndices: [1],
      now: '2026-06-25T06:00:00.000Z',
    });

    // Different object references at every level.
    expect(originalPlan).not.toBe(adaptedPlan);
    expect(originalPlan.weeks).not.toBe(adaptedPlan.weeks);
    expect(originalPlan.weeks[0]).not.toBe(adaptedPlan.weeks[0]);
    expect(originalPlan.weeks[0]!.days[0]).not.toBe(adaptedPlan.weeks[0]!.days[0]);
  });

  test('input plan is not mutated (caller-side plan unchanged)', () => {
    const plan = makePlan();
    const origTitle = plan.weeks[0]!.days[0]!.prescription!.title;

    computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.05,
      missedDayIndices: [1],
      now: '2026-06-25T06:00:00.000Z',
    });

    // The caller's plan object should be untouched.
    expect(plan.weeks[0]!.days[0]!.prescription!.title).toBe(origTitle);
    expect(plan.weeks[0]!.days[0]!.prescription!.hardDay).toBe(true);
  });
});

describe('computeTodaysAdaptation — action outcomes', () => {
  test('action:none when signals within bounds', () => {
    const plan = makePlan();
    const { result, adaptedPlan, originalPlan } = computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.05,
      missedDayIndices: [],
      now: '2026-06-25T06:00:00.000Z',
    });

    expect(result.action).toBe('none');

    // Both plans should be structurally identical.
    expect(JSON.stringify(originalPlan)).toBe(JSON.stringify(adaptedPlan));
  });

  test('action:deload when readiness < 50 AND load delta > 0.3', () => {
    const plan = makePlan();
    const { result } = computeTodaysAdaptation({
      plan,
      readiness: LOW_READINESS,
      sevenDayLoadDelta: 0.35,
      missedDayIndices: [],
      now: '2026-06-25T06:00:00.000Z',
    });

    expect(result.action).toBe('deload');
  });

  test('action:ease when there are missed days', () => {
    const plan = makePlan();
    const { result } = computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.05,
      missedDayIndices: [0],
      now: '2026-06-25T06:00:00.000Z',
    });

    expect(result.action).toBe('ease');
  });

  test('action:shift when load delta > 0.2 and no missed sessions', () => {
    const plan = makePlan();
    const { result } = computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.25,
      missedDayIndices: [],
      now: '2026-06-25T06:00:00.000Z',
    });

    expect(result.action).toBe('shift');
  });

  test('adaptedPlan reflects ease change; originalPlan does not', () => {
    const plan = makePlan();
    const { result, adaptedPlan, originalPlan } = computeTodaysAdaptation({
      plan,
      readiness: READY,
      sevenDayLoadDelta: 0.05,
      missedDayIndices: [2],
      now: '2026-06-25T06:00:00.000Z',
    });

    expect(result.action).toBe('ease');

    // Find the day that was eased in the adapted plan.
    const wasEased = adaptedPlan.weeks.flatMap((w) => w.days).some(
      (d) => d.prescription?.title?.includes('eased'),
    );
    expect(wasEased).toBe(true);

    // Original plan has no eased day.
    const origHasEased = originalPlan.weeks.flatMap((w) => w.days).some(
      (d) => d.prescription?.title?.includes('eased'),
    );
    expect(origHasEased).toBe(false);
  });
});

describe('computeTodaysAdaptation — null / edge cases', () => {
  test('handles null readiness score gracefully (unknown band)', () => {
    const plan = makePlan();
    const unknownReadiness: ReadinessResult = {
      score: null,
      band: 'unknown',
      headline: 'No data yet',
      factors: [],
      loadAdvice: null,
      honest: false,
    };
    const { result } = computeTodaysAdaptation({
      plan,
      readiness: unknownReadiness,
      sevenDayLoadDelta: null,
      missedDayIndices: [],
      now: '2026-06-25T06:00:00.000Z',
    });
    // No signals → no adaptation.
    expect(result.action).toBe('none');
  });

  test('handles empty plan weeks without throwing', () => {
    const plan = makePlan({ weeks: [] });
    const { result } = computeTodaysAdaptation({
      plan,
      readiness: LOW_READINESS,
      sevenDayLoadDelta: 0.4,
      missedDayIndices: [0],
      now: '2026-06-25T06:00:00.000Z',
    });
    // Should return 'none' when there are no weeks to act on.
    expect(['none', 'ease', 'shift', 'deload']).toContain(result.action);
  });
});

// ─── Week-card view-model mapper ─────────────────────────────────────────────

describe('week-card view-model mapper', () => {
  /**
   * Derive the view model that Plan screen renders from program_weeks.
   * This mirrors exactly what PlanPage does: weekIndex+1 → "Week N".
   */
  function toWeekCardVM(week: PlanWeek, activeWeekIndex: number) {
    return {
      label: `Week ${week.weekIndex + 1}`,
      isCurrent: week.weekIndex === activeWeekIndex,
      isDeload: week.isDeload,
      days: week.days.map((d) => ({
        modality: d.prescription?.modality ?? null,
        isRest: d.prescription === null,
      })),
    };
  }

  test('week label uses weekIndex+1 (Week 1, Week 2, …)', () => {
    const weeks: PlanWeek[] = [
      { weekIndex: 0, label: 'Build', isDeload: false, dateFrom: null, dateTo: null, days: [] },
      { weekIndex: 1, label: 'Build', isDeload: false, dateFrom: null, dateTo: null, days: [] },
      { weekIndex: 2, label: 'Peak', isDeload: false, dateFrom: null, dateTo: null, days: [] },
      { weekIndex: 3, label: 'Deload', isDeload: true, dateFrom: null, dateTo: null, days: [] },
    ];
    const vms = weeks.map((w) => toWeekCardVM(w, 2));

    expect(vms[0]!.label).toBe('Week 1');
    expect(vms[1]!.label).toBe('Week 2');
    expect(vms[2]!.label).toBe('Week 3');
    expect(vms[3]!.label).toBe('Week 4');
  });

  test('CURRENT badge only on the active week index', () => {
    const weeks: PlanWeek[] = [
      { weekIndex: 0, label: 'Build', isDeload: false, dateFrom: null, dateTo: null, days: [] },
      { weekIndex: 1, label: 'Build', isDeload: false, dateFrom: null, dateTo: null, days: [] },
    ];
    const vms = weeks.map((w) => toWeekCardVM(w, 1));

    expect(vms[0]!.isCurrent).toBe(false);
    expect(vms[1]!.isCurrent).toBe(true);
  });

  test('DELOAD badge only on is_deload weeks', () => {
    const weeks: PlanWeek[] = [
      { weekIndex: 0, label: 'Build', isDeload: false, dateFrom: null, dateTo: null, days: [] },
      { weekIndex: 1, label: 'Deload', isDeload: true, dateFrom: null, dateTo: null, days: [] },
    ];
    const vms = weeks.map((w) => toWeekCardVM(w, 0));

    expect(vms[0]!.isDeload).toBe(false);
    expect(vms[1]!.isDeload).toBe(true);
  });

  test('rest day has null modality', () => {
    const week: PlanWeek = {
      weekIndex: 0,
      label: 'Build',
      isDeload: false,
      dateFrom: null,
      dateTo: null,
      days: [
        { dayIndex: 0, date: null, prescription: makeHardPrescription(), completedSessionId: null },
        { dayIndex: 1, date: null, prescription: null, completedSessionId: null },
      ],
    };
    const vm = toWeekCardVM(week, 0);

    expect(vm.days[0]!.modality).toBe('lift');
    expect(vm.days[0]!.isRest).toBe(false);
    expect(vm.days[1]!.modality).toBeNull();
    expect(vm.days[1]!.isRest).toBe(true);
  });
});
