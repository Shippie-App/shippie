import { describe, expect, it } from 'bun:test';
import { buildShelfItems } from './Shelf.tsx';
import type { Recipe, RecipeVersion } from '../lib/types.ts';

// ── minimal factories ─────────────────────────────────────────────────────────

function makeRecipe(id: string, title: string, createdAt = 0): Recipe {
  return {
    id,
    title,
    servings: 2,
    ingredients: [],
    steps: [],
    tags: [],
    rootVersionId: `${id}-root`,
    createdAt,
    updatedAt: createdAt,
  };
}

function makeVersion(
  id: string,
  recipeId: string,
  createdAt = 0,
): RecipeVersion {
  return {
    id,
    recipeId,
    label: id,
    constraints: [],
    rationale: 'Original',
    diff: {
      ingredientsAdded: [],
      ingredientsRemoved: [],
      ingredientsChanged: [],
      stepsChanged: [],
    },
    ingredients: [],
    steps: [],
    servings: 2,
    source: 'manual',
    createdAt,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('buildShelfItems', () => {
  it('returns one card per recipe with correct version count', () => {
    const r1 = makeRecipe('r1', 'Banana Bread', 1000);
    const r2 = makeRecipe('r2', 'Pizza Dough', 2000);
    const v1 = makeVersion('v1', 'r1', 1000);
    const v2 = makeVersion('v2', 'r1', 2000);
    const v3 = makeVersion('v3', 'r2', 2000);

    const items = buildShelfItems([r1, r2], [v1, v2, v3]);
    expect(items).toHaveLength(2);
    const item1 = items.find((i) => i.recipeId === 'r1')!;
    expect(item1.versionCount).toBe(2);
    const item2 = items.find((i) => i.recipeId === 'r2')!;
    expect(item2.versionCount).toBe(1);
  });

  it('uses rootVersionId as latestVersionId when no versions exist', () => {
    const r = makeRecipe('r1', 'Test', 1000);
    const items = buildShelfItems([r], []);
    expect(items[0]!.latestVersionId).toBe('r1-root');
    expect(items[0]!.versionCount).toBe(0);
  });

  it('returns the latest version id (highest createdAt)', () => {
    const r = makeRecipe('r1', 'Test', 1000);
    const v1 = makeVersion('v1', 'r1', 1000);
    const v2 = makeVersion('v2', 'r1', 3000);
    const items = buildShelfItems([r], [v1, v2]);
    expect(items[0]!.latestVersionId).toBe('v2');
  });

  it('sorts recipes newest-first by createdAt', () => {
    const r1 = makeRecipe('r1', 'Old', 1000);
    const r2 = makeRecipe('r2', 'New', 2000);
    const items = buildShelfItems([r1, r2], []);
    expect(items[0]!.recipeId).toBe('r2');
    expect(items[1]!.recipeId).toBe('r1');
  });

  it('returns empty array for no recipes', () => {
    expect(buildShelfItems([], [])).toEqual([]);
  });

  it('only counts versions belonging to the recipe', () => {
    const r1 = makeRecipe('r1', 'Bread', 1000);
    const r2 = makeRecipe('r2', 'Cake', 2000);
    // Two versions for r2, zero for r1
    const v1 = makeVersion('v1', 'r2', 1000);
    const v2 = makeVersion('v2', 'r2', 2000);
    const items = buildShelfItems([r1, r2], [v1, v2]);
    const item1 = items.find((i) => i.recipeId === 'r1')!;
    expect(item1.versionCount).toBe(0);
    const item2 = items.find((i) => i.recipeId === 'r2')!;
    expect(item2.versionCount).toBe(2);
  });
});
