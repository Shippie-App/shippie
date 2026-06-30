import { describe, expect, it } from 'bun:test';
import {
  currentStage,
  nextIntervention,
  urgencyForBatch,
  q10Rate,
  adjustBatchTimeline,
} from './engine.ts';
import type { FermentationBatch } from './types.ts';

const HOUR = 3_600_000;
const NOW = 1_700_000_000_000;

/** Build a batch that started `elapsedH` hours before NOW. */
function makeBatch(elapsedH: number, partial: Partial<FermentationBatch> = {}): FermentationBatch {
  return {
    id: 'b1',
    name: 'Test',
    category: 'bread',
    categoryLabel: 'Bread',
    startedAt: NOW - elapsedH * HOUR,
    formula: {},
    stages: [],
    interventions: [],
    notes: [],
    status: 'active',
    ...partial,
  };
}

describe('currentStage', () => {
  it('returns the stage containing the now-offset', () => {
    const batch = makeBatch(3, {
      stages: [
        { id: 's1', name: 'Mix', type: 'active', startH: 0, durationH: 1 },
        { id: 's2', name: 'Bulk', type: 'active', startH: 1, durationH: 5 },
      ],
    });
    expect(currentStage(batch, NOW)?.id).toBe('s2');
  });

  it('returns null when no stage spans now', () => {
    const batch = makeBatch(10, {
      stages: [{ id: 's1', name: 'Mix', type: 'active', startH: 0, durationH: 1 }],
    });
    expect(currentStage(batch, NOW)).toBeNull();
  });
});

describe('nextIntervention', () => {
  it('returns the earliest not-done intervention by atH', () => {
    const batch = makeBatch(2, {
      interventions: [
        { id: 'i1', name: 'A', atH: -1, done: true, icon: 'fold' },
        { id: 'i2', name: 'B', atH: 5, done: false, icon: 'fold' },
        { id: 'i3', name: 'C', atH: 3, done: false, icon: 'fold' },
      ],
    });
    expect(nextIntervention(batch, NOW)?.id).toBe('i3');
  });

  it('returns null when all are done', () => {
    const batch = makeBatch(2, {
      interventions: [{ id: 'i1', name: 'A', atH: 1, done: true, icon: 'fold' }],
    });
    expect(nextIntervention(batch, NOW)).toBeNull();
  });
});

describe('urgencyForBatch', () => {
  it('is urgent when an undone intervention is flagged urgent', () => {
    const batch = makeBatch(1, {
      interventions: [{ id: 'i1', name: 'A', atH: 10, done: false, icon: 'fold', urgent: true }],
    });
    expect(urgencyForBatch(batch, NOW)).toBe('urgent');
  });

  it('is urgent when an undone intervention is overdue (< -0.25h relative)', () => {
    // started 1h ago, intervention at +0.5h → relative -0.5h
    const batch = makeBatch(1, {
      interventions: [{ id: 'i1', name: 'A', atH: 0.5, done: false, icon: 'fold' }],
    });
    expect(urgencyForBatch(batch, NOW)).toBe('urgent');
  });

  it('is due when the next undone intervention is within [-1, 2] relative', () => {
    // started 2h ago, intervention at +3h → relative +1h → due
    const batch = makeBatch(2, {
      interventions: [{ id: 'i1', name: 'A', atH: 3, done: false, icon: 'fold' }],
    });
    expect(urgencyForBatch(batch, NOW)).toBe('due');
  });

  it('is ok when the next undone intervention is far in the future', () => {
    const batch = makeBatch(0, {
      interventions: [{ id: 'i1', name: 'A', atH: 12, done: false, icon: 'fold' }],
    });
    expect(urgencyForBatch(batch, NOW)).toBe('ok');
  });

  it('is ok when there are no pending interventions', () => {
    const batch = makeBatch(2, {
      interventions: [{ id: 'i1', name: 'A', atH: -1, done: true, icon: 'fold' }],
    });
    expect(urgencyForBatch(batch, NOW)).toBe('ok');
  });
});

describe('q10Rate', () => {
  it('is 1 at the reference temperature', () => {
    expect(q10Rate(24)).toBeCloseTo(1, 10);
  });

  it('doubles +10°C above reference', () => {
    expect(q10Rate(34)).toBeCloseTo(2, 10);
  });

  it('halves -10°C below reference', () => {
    expect(q10Rate(14)).toBeCloseTo(0.5, 10);
  });
});

describe('adjustBatchTimeline', () => {
  it('leaves cold stages unaffected by room temperature', () => {
    const batch = makeBatch(0, {
      stages: [{ id: 'c1', name: 'Cold Proof', type: 'cold', startH: 0, durationH: 24 }],
    });
    const warmed = adjustBatchTimeline(batch, 30, NOW);
    expect(warmed.stages[0]!.durationH).toBe(24);
  });

  it('compresses a future active stage when warmer than reference', () => {
    const batch = makeBatch(0, {
      stages: [{ id: 'a1', name: 'Bulk', type: 'active', startH: 1, durationH: 10 }],
    });
    const warmed = adjustBatchTimeline(batch, 34, NOW); // rate 2 → halve
    expect(warmed.stages[0]!.durationH).toBeCloseTo(5, 6);
  });

  it('expands a future active stage when cooler than reference', () => {
    const batch = makeBatch(0, {
      stages: [{ id: 'a1', name: 'Bulk', type: 'active', startH: 1, durationH: 10 }],
    });
    const cooled = adjustBatchTimeline(batch, 14, NOW); // rate 0.5 → double
    expect(cooled.stages[0]!.durationH).toBeCloseTo(20, 6);
  });

  it('leaves fully-past stages untouched', () => {
    // started 10h ago; stage ran 0..2h relative (ended 8h ago)
    const batch = makeBatch(10, {
      stages: [{ id: 'p1', name: 'Mix', type: 'active', startH: 0, durationH: 2 }],
    });
    const warmed = adjustBatchTimeline(batch, 30, NOW);
    expect(warmed.stages[0]!.durationH).toBe(2);
    expect(warmed.stages[0]!.startH).toBeCloseTo(0, 6);
  });

  it('cascades the shift into later stages and undone future interventions', () => {
    const batch = makeBatch(0, {
      stages: [
        { id: 'a1', name: 'Bulk', type: 'active', startH: 0, durationH: 10 },
        { id: 'a2', name: 'Bake', type: 'active', startH: 10, durationH: 1 },
      ],
      interventions: [{ id: 'i1', name: 'Bake', atH: 10, done: false, icon: 'flame' }],
    });
    // Bulk halves 10→5 (shift -5); Bake then starts at 5 and halves 1→0.5
    // (further shift -0.5). Interventions shift by the FINAL cumulative cs (-5.5).
    const warmed = adjustBatchTimeline(batch, 34, NOW);
    expect(warmed.stages[1]!.startH).toBeCloseTo(5, 6);
    expect(warmed.stages[1]!.durationH).toBeCloseTo(0.5, 6);
    expect(warmed.interventions[0]!.atH).toBeCloseTo(4.5, 6);
  });
});
