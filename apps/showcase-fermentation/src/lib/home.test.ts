import { describe, expect, it } from 'bun:test';
import { nextActionBatch, QUICK_STARTS, quickStartTemplate } from './home.ts';
import type { FermentationBatch } from './types.ts';

const HOUR = 3_600_000;
const NOW = 1_700_000_000_000;

function makeBatch(
  id: string,
  elapsedH: number,
  partial: Partial<FermentationBatch> = {},
): FermentationBatch {
  return {
    id,
    name: id,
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

describe('nextActionBatch', () => {
  it('returns null for an empty list', () => {
    expect(nextActionBatch([], NOW)).toBeNull();
  });

  it('prefers an urgent (overdue) batch over a calm one', () => {
    const calm = makeBatch('calm', 1, {
      interventions: [{ id: 'i1', name: 'Check', atH: 50, done: false, icon: 'check' }],
    });
    const urgent = makeBatch('urgent', 5, {
      interventions: [{ id: 'i2', name: 'Fold', atH: 1, done: false, icon: 'fold' }],
    });
    expect(nextActionBatch([calm, urgent], NOW)?.id).toBe('urgent');
  });

  it('among equally-urgent batches, picks the soonest next action', () => {
    const soon = makeBatch('soon', 0, {
      interventions: [{ id: 'a', name: 'Fold', atH: 1, done: false, icon: 'fold' }],
    });
    const later = makeBatch('later', 0, {
      interventions: [{ id: 'b', name: 'Fold', atH: 2, done: false, icon: 'fold' }],
    });
    expect(nextActionBatch([later, soon], NOW)?.id).toBe('soon');
  });

  it('does not mutate the input array', () => {
    const a = makeBatch('a', 0, {
      interventions: [{ id: 'x', name: 'Fold', atH: 2, done: false, icon: 'fold' }],
    });
    const b = makeBatch('b', 0, {
      interventions: [{ id: 'y', name: 'Fold', atH: 1, done: false, icon: 'fold' }],
    });
    const input = [a, b];
    nextActionBatch(input, NOW);
    expect(input[0]!.id).toBe('a');
  });
});

describe('quick starts', () => {
  it('offers between four and six choices', () => {
    expect(QUICK_STARTS.length).toBeGreaterThanOrEqual(4);
    expect(QUICK_STARTS.length).toBeLessThanOrEqual(6);
  });

  it('every quick-start maps to a real template', () => {
    for (const q of QUICK_STARTS) {
      expect(quickStartTemplate(q.templateId)).not.toBeNull();
    }
  });

  it('returns null for an unknown template id', () => {
    expect(quickStartTemplate('nope')).toBeNull();
  });
});
