import { describe, expect, it } from 'bun:test';
import { buildSessionSummary, buildShareText, prsForWorkout } from './session-summary.ts';
import type { SessionSummaryInput, SessionPrSummary } from './session-summary.ts';

// ── fixtures ──────────────────────────────────────────────────────────────────

const START = '2026-06-24T09:00:00.000Z';
const END = '2026-06-24T10:00:00.000Z';

function makeInput(overrides: Partial<SessionSummaryInput> = {}): SessionSummaryInput {
  return {
    workingSets: [
      { weight: 100, reps: 5, unit: 'kg' },
      { weight: 100, reps: 5, unit: 'kg' },
      { weight: 100, reps: 5, unit: 'kg' },
    ],
    durationMinutes: 60,
    exerciseCount: 5,
    prs: [],
    startedAt: START,
    completedAt: END,
    ...overrides,
  };
}

const samplePr: SessionPrSummary = {
  kind: 'variant',
  weight: 120,
  reps: 1,
  unit: 'kg',
  exerciseName: 'Barbell Back Squat',
};

// ── tonnage ───────────────────────────────────────────────────────────────────

describe('buildSessionSummary — tonnage', () => {
  it('sums weight × reps over working sets', () => {
    const summary = buildSessionSummary(makeInput());
    // 3 sets × 100 kg × 5 reps = 1500
    expect(summary.totalTonnage).toBe(1500);
  });

  it('rounds fractional tonnage', () => {
    const summary = buildSessionSummary(
      makeInput({
        workingSets: [{ weight: 102.5, reps: 3, unit: 'kg' }],
      }),
    );
    // 102.5 × 3 = 307.5 → rounds to 308
    expect(summary.totalTonnage).toBe(308);
  });

  it('returns 0 tonnage for empty working sets', () => {
    const summary = buildSessionSummary(makeInput({ workingSets: [] }));
    expect(summary.totalTonnage).toBe(0);
  });
});

// ── setCount ─────────────────────────────────────────────────────────────────

describe('buildSessionSummary — setCount', () => {
  it('reflects the number of working sets passed in', () => {
    const summary = buildSessionSummary(makeInput());
    expect(summary.setCount).toBe(3);
  });

  it('is 0 for an empty session', () => {
    const summary = buildSessionSummary(makeInput({ workingSets: [] }));
    expect(summary.setCount).toBe(0);
  });
});

// ── dominant unit ─────────────────────────────────────────────────────────────

describe('buildSessionSummary — dominant unit', () => {
  it('picks kg when all sets are kg', () => {
    const summary = buildSessionSummary(makeInput());
    expect(summary.unit).toBe('kg');
  });

  it('picks lb when all sets are lb', () => {
    const summary = buildSessionSummary(
      makeInput({
        workingSets: [
          { weight: 225, reps: 5, unit: 'lb' },
          { weight: 225, reps: 5, unit: 'lb' },
        ],
      }),
    );
    expect(summary.unit).toBe('lb');
  });

  it('picks the majority unit in a mixed-unit session', () => {
    // 3 lb sets vs 2 kg sets → lb wins
    const summary = buildSessionSummary(
      makeInput({
        workingSets: [
          { weight: 225, reps: 5, unit: 'lb' },
          { weight: 225, reps: 5, unit: 'lb' },
          { weight: 225, reps: 5, unit: 'lb' },
          { weight: 100, reps: 5, unit: 'kg' },
          { weight: 100, reps: 5, unit: 'kg' },
        ],
      }),
    );
    expect(summary.unit).toBe('lb');
  });

  it('defaults to kg for an empty session', () => {
    const summary = buildSessionSummary(makeInput({ workingSets: [] }));
    expect(summary.unit).toBe('kg');
  });
});

// ── headline ─────────────────────────────────────────────────────────────────

describe('buildSessionSummary — headline', () => {
  it('gives a calm headline with no PRs', () => {
    const summary = buildSessionSummary(makeInput({ prs: [] }));
    // exerciseCount=5 → "Solid session."
    expect(summary.headline).toBe('Solid session.');
  });

  it('leads with the PR when prCount is 1', () => {
    const summary = buildSessionSummary(makeInput({ prs: [samplePr] }));
    expect(summary.headline).toBe('New PR session.');
  });

  it('calls out the count when prCount > 1', () => {
    const prs = [samplePr, { ...samplePr, exerciseName: 'Bench Press' }];
    const summary = buildSessionSummary(makeInput({ prs }));
    expect(summary.headline).toBe('2 new PRs.');
  });

  it('gives a sane headline for an empty session — no crash', () => {
    const summary = buildSessionSummary(
      makeInput({ workingSets: [], exerciseCount: 0, prs: [] }),
    );
    expect(summary.headline).toBe('Session logged.');
    expect(summary.prCount).toBe(0);
    expect(summary.setCount).toBe(0);
  });

  it('uses "Work done." for a short session with no PR', () => {
    const summary = buildSessionSummary(
      makeInput({
        workingSets: [{ weight: 100, reps: 5, unit: 'kg' }],
        exerciseCount: 2,
        prs: [],
      }),
    );
    expect(summary.headline).toBe('Work done.');
  });

  it('uses "Session complete." for a single-exercise session with no PR', () => {
    const summary = buildSessionSummary(
      makeInput({
        workingSets: [{ weight: 100, reps: 5, unit: 'kg' }],
        exerciseCount: 1,
        prs: [],
      }),
    );
    expect(summary.headline).toBe('Session complete.');
  });
});

// ── pass-through fields ───────────────────────────────────────────────────────

describe('buildSessionSummary — pass-through fields', () => {
  it('echoes durationMinutes, exerciseCount, prs, prCount', () => {
    const summary = buildSessionSummary(makeInput({ durationMinutes: 52, prs: [samplePr] }));
    expect(summary.durationMinutes).toBe(52);
    expect(summary.exerciseCount).toBe(5);
    expect(summary.prCount).toBe(1);
    expect(summary.prs).toEqual([samplePr]);
  });
});

// ── prsForWorkout (PRs carried into the completion card) ────────────────────────

describe('prsForWorkout', () => {
  const steps = [
    { id: 'step-squat', exercise_id: 'ex-squat' },
    { id: 'step-bench', exercise_id: 'ex-bench' },
  ];
  const names: Record<string, string> = { 'ex-squat': 'Back Squat', 'ex-bench': 'Bench Press' };
  const exerciseName = (id: string) => names[id];

  it('maps a PR to its exercise name + the set unit', () => {
    const result = prsForWorkout({
      prs: [{ set_id: 's1', kind: 'variant', weight: 120, reps: 3 }],
      sets: [{ id: 's1', step_id: 'step-squat', unit: 'kg' }],
      steps,
      exerciseName,
    });
    expect(result).toEqual([
      { kind: 'variant', weight: 120, reps: 3, unit: 'kg', exerciseName: 'Back Squat' },
    ]);
  });

  it('ignores PRs whose set is not in this workout (from prior sessions)', () => {
    const result = prsForWorkout({
      prs: [{ set_id: 'other', kind: 'variant', weight: 999, reps: 1 }],
      sets: [{ id: 's1', step_id: 'step-squat', unit: 'kg' }],
      steps,
      exerciseName,
    });
    expect(result).toEqual([]);
  });

  it('keeps only the best PR per exercise (one set can yield variant+lineage+rep-range)', () => {
    const result = prsForWorkout({
      prs: [
        { set_id: 's1', kind: 'rep-range', weight: 120, reps: 3 },
        { set_id: 's1', kind: 'variant', weight: 120, reps: 3 },
        { set_id: 's2', kind: 'lineage', weight: 125, reps: 2 },
      ],
      sets: [
        { id: 's1', step_id: 'step-squat', unit: 'kg' },
        { id: 's2', step_id: 'step-squat', unit: 'kg' },
      ],
      steps,
      exerciseName,
    });
    // Both sets are squats; best is 125 kg.
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ exerciseName: 'Back Squat', weight: 125, reps: 2 });
  });

  it('returns one row per distinct exercise, sorted by weight desc', () => {
    const result = prsForWorkout({
      prs: [
        { set_id: 's1', kind: 'variant', weight: 80, reps: 5 },
        { set_id: 's2', kind: 'variant', weight: 120, reps: 3 },
      ],
      sets: [
        { id: 's1', step_id: 'step-bench', unit: 'kg' },
        { id: 's2', step_id: 'step-squat', unit: 'kg' },
      ],
      steps,
      exerciseName,
    });
    expect(result.map((p) => p.exerciseName)).toEqual(['Back Squat', 'Bench Press']);
  });

  it('skips PRs whose exercise name cannot be resolved', () => {
    const result = prsForWorkout({
      prs: [{ set_id: 's1', kind: 'variant', weight: 120, reps: 3 }],
      sets: [{ id: 's1', step_id: 'step-unknown', unit: 'kg' }],
      steps,
      exerciseName,
    });
    expect(result).toEqual([]);
  });
});

// ── buildShareText ────────────────────────────────────────────────────────────

describe('buildShareText', () => {
  function summaryFor(overrides: Partial<SessionSummaryInput> = {}) {
    return buildSessionSummary(makeInput(overrides));
  }

  it('contains exercise count, set count, tonnage, and duration', () => {
    const text = buildShareText(summaryFor());
    expect(text).toContain('5 exercises');
    expect(text).toContain('3 sets');
    expect(text).toContain('1,500 kg');
    expect(text).toContain('60 min');
  });

  it('includes PR lines when PRs are present', () => {
    const text = buildShareText(summaryFor({ prs: [samplePr] }));
    expect(text).toContain('Barbell Back Squat');
    expect(text).toContain('120 kg');
  });

  it('omits PR section when there are no PRs', () => {
    const text = buildShareText(summaryFor({ prs: [] }));
    expect(text).not.toContain('PR:');
  });

  it('always ends with Lift attribution line', () => {
    const text = buildShareText(summaryFor());
    expect(text).toContain('— logged in Lift');
    const lines = text.split('\n');
    expect(lines[lines.length - 1]).toBe('— logged in Lift');
  });

  it('handles singular "exercise" and "set" correctly', () => {
    const text = buildShareText(
      summaryFor({
        workingSets: [{ weight: 80, reps: 10, unit: 'kg' }],
        exerciseCount: 1,
      }),
    );
    expect(text).toContain('1 exercise ·');
    expect(text).toContain('1 set ·');
  });

  it('handles an empty session without crashing', () => {
    const summary = buildSessionSummary(
      makeInput({ workingSets: [], exerciseCount: 0, prs: [] }),
    );
    const text = buildShareText(summary);
    expect(text).toContain('0 exercises');
    expect(text).toContain('0 sets');
    expect(text).toContain('— logged in Lift');
  });
});
