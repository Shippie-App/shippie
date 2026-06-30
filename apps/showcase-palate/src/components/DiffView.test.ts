// palate. — DiffView pure helper tests
import { describe, expect, it } from 'bun:test';
import { formatDiff } from './DiffView.tsx';
import type { RecipeDiff } from '../lib/recipe-types.ts';

function emptyDiff(): RecipeDiff {
  return {
    ingredientsAdded: [],
    ingredientsRemoved: [],
    ingredientsChanged: [],
    stepsChanged: [],
  };
}

describe('formatDiff', () => {
  it('returns empty rows for empty diff', () => {
    expect(formatDiff(emptyDiff())).toHaveLength(0);
  });

  it('produces one added row per added ingredient', () => {
    const diff: RecipeDiff = { ...emptyDiff(), ingredientsAdded: ['olive oil', 'garlic'] };
    const rows = formatDiff(diff);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.kind).toBe('added');
    expect(rows[0]!.label).toBe('olive oil');
    expect(rows[1]!.kind).toBe('added');
    expect(rows[1]!.label).toBe('garlic');
  });

  it('produces one removed row per removed ingredient', () => {
    const diff: RecipeDiff = { ...emptyDiff(), ingredientsRemoved: ['butter'] };
    const rows = formatDiff(diff);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('removed');
    expect(rows[0]!.label).toBe('butter');
  });

  it('produces changed row with from and to for each changed ingredient', () => {
    const diff: RecipeDiff = {
      ...emptyDiff(),
      ingredientsChanged: [{ name: 'flour', from: '200 g', to: '100 g' }],
    };
    const rows = formatDiff(diff);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('changed');
    expect(rows[0]!.label).toBe('flour');
    expect(rows[0]!.from).toBe('200 g');
    expect(rows[0]!.to).toBe('100 g');
  });

  it('produces step-changed row with 1-based label for changed steps', () => {
    const diff: RecipeDiff = {
      ...emptyDiff(),
      stepsChanged: [{ index: 2, from: 'old text', to: 'new text' }],
    };
    const rows = formatDiff(diff);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('step-changed');
    expect(rows[0]!.label).toBe('step 3');
    expect(rows[0]!.from).toBe('old text');
    expect(rows[0]!.to).toBe('new text');
  });

  it('combines all categories in order: added, removed, changed, step-changed', () => {
    const diff: RecipeDiff = {
      ingredientsAdded: ['garlic'],
      ingredientsRemoved: ['onion'],
      ingredientsChanged: [{ name: 'salt', from: '1 tsp', to: '2 tsp' }],
      stepsChanged: [{ index: 0, from: 'old step', to: 'new step' }],
    };
    const rows = formatDiff(diff);
    expect(rows).toHaveLength(4);
    expect(rows[0]!.kind).toBe('added');
    expect(rows[1]!.kind).toBe('removed');
    expect(rows[2]!.kind).toBe('changed');
    expect(rows[3]!.kind).toBe('step-changed');
  });

  it('step label is 1-based (index 0 → step 1)', () => {
    const diff: RecipeDiff = {
      ...emptyDiff(),
      stepsChanged: [{ index: 0, from: 'Boil water', to: 'Boil salted water' }],
    };
    const rows = formatDiff(diff);
    expect(rows[0]!.label).toBe('step 1');
  });

  it('changed row has no from/to when ingredient changed entry is missing them', () => {
    const diff: RecipeDiff = {
      ...emptyDiff(),
      ingredientsChanged: [{ name: 'sugar', from: '', to: '50 g' }],
    };
    const rows = formatDiff(diff);
    expect(rows[0]!.from).toBe('');
    expect(rows[0]!.to).toBe('50 g');
  });
});
