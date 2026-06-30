import { describe, expect, it } from 'bun:test';
import { selectDiff } from './RecipeView.tsx';
import type { RecipeVersion } from '../lib/types.ts';
import type { RecipeDiff } from '../lib/recipe-types.ts';

// ── minimal factory ───────────────────────────────────────────────────────────

function makeVersion(
  id: string,
  recipeId: string,
  parentVersionId?: string,
  diff?: Partial<RecipeDiff>,
): RecipeVersion {
  return {
    id,
    recipeId,
    parentVersionId,
    label: id,
    constraints: [],
    rationale: 'test',
    diff: {
      ingredientsAdded: diff?.ingredientsAdded ?? [],
      ingredientsRemoved: diff?.ingredientsRemoved ?? [],
      ingredientsChanged: diff?.ingredientsChanged ?? [],
      stepsChanged: diff?.stepsChanged ?? [],
    },
    ingredients: [],
    steps: [],
    servings: 2,
    source: 'manual',
    createdAt: 0,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('selectDiff', () => {
  it('returns empty diff when fromId === toId', () => {
    const diff = selectDiff([], 'v1', 'v1');
    expect(diff.ingredientsAdded).toHaveLength(0);
    expect(diff.ingredientsRemoved).toHaveLength(0);
    expect(diff.ingredientsChanged).toHaveLength(0);
    expect(diff.stepsChanged).toHaveLength(0);
  });

  it('returns empty diff when toId is not found in versions', () => {
    const diff = selectDiff([], 'v1', 'v99');
    expect(diff.ingredientsAdded).toHaveLength(0);
  });

  it('returns stored diff when parent matches fromId', () => {
    const v2 = makeVersion('v2', 'r1', 'v1', {
      ingredientsAdded: ['olive oil'],
    });
    const diff = selectDiff([v2], 'v1', 'v2');
    expect(diff.ingredientsAdded).toContain('olive oil');
  });

  it('returns stored diff even when parent does not match fromId directly', () => {
    const v3 = makeVersion('v3', 'r1', 'v2', {
      ingredientsRemoved: ['butter'],
    });
    const diff = selectDiff([v3], 'v1', 'v3');
    expect(diff.ingredientsRemoved).toContain('butter');
  });

  it('returns ingredientsChanged entries correctly', () => {
    const v2 = makeVersion('v2', 'r1', 'v1', {
      ingredientsChanged: [{ name: 'flour', from: '200 g', to: '100 g' }],
    });
    const diff = selectDiff([v2], 'v1', 'v2');
    expect(diff.ingredientsChanged).toHaveLength(1);
    expect(diff.ingredientsChanged[0]!.name).toBe('flour');
    expect(diff.ingredientsChanged[0]!.from).toBe('200 g');
    expect(diff.ingredientsChanged[0]!.to).toBe('100 g');
  });

  it('returns empty diff for root version (no parent)', () => {
    const root = makeVersion('v1', 'r1', undefined, {
      ingredientsAdded: [],
    });
    // fromId same as toId → empty
    const diff = selectDiff([root], 'v1', 'v1');
    expect(diff.ingredientsAdded).toHaveLength(0);
  });
});

