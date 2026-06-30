import { describe, expect, it } from 'bun:test';
import { makeRecipe, makeVersion } from './recipe-types.ts';
import type { Recipe, RecipeVersion } from './recipe-types.ts';

describe('makeRecipe', () => {
  it('returns a valid recipe with required defaults', () => {
    const r = makeRecipe({ title: 'Pasta' });
    expect(r.id).toBeTruthy();
    expect(r.title).toBe('Pasta');
    expect(r.servings).toBe(2);
    expect(Array.isArray(r.ingredients)).toBe(true);
    expect(Array.isArray(r.steps)).toBe(true);
    expect(Array.isArray(r.tags)).toBe(true);
    expect(typeof r.createdAt).toBe('number');
    expect(typeof r.updatedAt).toBe('number');
    expect(r.rootVersionId).toBeTruthy();
  });

  it('accepts partial overrides', () => {
    const r = makeRecipe({ title: 'Curry', servings: 4, tags: ['spicy'] });
    expect(r.servings).toBe(4);
    expect(r.tags).toEqual(['spicy']);
  });

  it('generates unique ids across calls', () => {
    const r1 = makeRecipe({ title: 'A' });
    const r2 = makeRecipe({ title: 'B' });
    expect(r1.id).not.toBe(r2.id);
    expect(r1.rootVersionId).not.toBe(r2.rootVersionId);
  });

  it('stable shape: all required keys present', () => {
    const r = makeRecipe({ title: 'Test' });
    const keys: (keyof Recipe)[] = [
      'id', 'title', 'servings', 'ingredients',
      'steps', 'tags', 'createdAt', 'updatedAt', 'rootVersionId',
    ];
    for (const key of keys) {
      expect(r).toHaveProperty(key);
    }
  });

  it('preserves explicit id if provided', () => {
    const r = makeRecipe({ title: 'Soup', id: 'my-id' });
    expect(r.id).toBe('my-id');
  });
});

describe('makeVersion', () => {
  it('returns a valid RecipeVersion with defaults', () => {
    const recipe = makeRecipe({ title: 'Soup' });
    const v = makeVersion({
      recipeId: recipe.id,
      label: 'v1',
      ingredients: recipe.ingredients,
      steps: recipe.steps,
      servings: recipe.servings,
    });
    expect(v.id).toBeTruthy();
    expect(v.recipeId).toBe(recipe.id);
    expect(v.label).toBe('v1');
    expect(v.source).toBe('manual');
    expect(v.constraints).toEqual([]);
    expect(typeof v.rationale).toBe('string');
    expect(typeof v.createdAt).toBe('number');
    expect(v.diff).toBeDefined();
    expect(Array.isArray(v.diff.ingredientsAdded)).toBe(true);
    expect(Array.isArray(v.diff.ingredientsRemoved)).toBe(true);
    expect(Array.isArray(v.diff.ingredientsChanged)).toBe(true);
    expect(Array.isArray(v.diff.stepsChanged)).toBe(true);
  });

  it('accepts parentVersionId', () => {
    const recipe = makeRecipe({ title: 'Soup' });
    const v = makeVersion({
      recipeId: recipe.id,
      label: 'v2',
      parentVersionId: 'parent-id',
      ingredients: [],
      steps: [],
      servings: 2,
    });
    expect(v.parentVersionId).toBe('parent-id');
  });

  it('accepts explicit source override', () => {
    const recipe = makeRecipe({ title: 'Soup' });
    const v = makeVersion({
      recipeId: recipe.id,
      label: 'v3',
      source: 'ai',
      ingredients: [],
      steps: [],
      servings: 2,
    });
    expect(v.source).toBe('ai');
  });

  it('generates unique ids across calls', () => {
    const recipe = makeRecipe({ title: 'Test' });
    const base = { recipeId: recipe.id, label: 'v1', ingredients: [], steps: [], servings: 2 };
    const v1 = makeVersion(base);
    const v2 = makeVersion(base);
    expect(v1.id).not.toBe(v2.id);
  });

  it('two versions without explicit diff have DISTINCT diff array references', () => {
    const recipe = makeRecipe({ title: 'Test' });
    const base = { recipeId: recipe.id, label: 'v1', ingredients: [], steps: [], servings: 2 };
    const v1 = makeVersion(base);
    const v2 = makeVersion(base);

    // Mutating v1's diff arrays must not affect v2
    v1.diff.ingredientsAdded.push('olive oil');
    v1.diff.ingredientsRemoved.push('butter');
    v1.diff.ingredientsChanged.push({ name: 'salt', from: '5 g', to: '10 g' });
    v1.diff.stepsChanged.push({ index: 0, from: 'old', to: 'new' });

    expect(v2.diff.ingredientsAdded).toHaveLength(0);
    expect(v2.diff.ingredientsRemoved).toHaveLength(0);
    expect(v2.diff.ingredientsChanged).toHaveLength(0);
    expect(v2.diff.stepsChanged).toHaveLength(0);

    // Also verify they are different object references
    expect(v1.diff.ingredientsAdded).not.toBe(v2.diff.ingredientsAdded);
    expect(v1.diff.ingredientsRemoved).not.toBe(v2.diff.ingredientsRemoved);
    expect(v1.diff.ingredientsChanged).not.toBe(v2.diff.ingredientsChanged);
    expect(v1.diff.stepsChanged).not.toBe(v2.diff.stepsChanged);
  });

  it('stable shape: all required RecipeVersion keys present', () => {
    const recipe = makeRecipe({ title: 'Test' });
    const v = makeVersion({
      recipeId: recipe.id,
      label: 'v1',
      ingredients: [],
      steps: [],
      servings: 2,
    });
    const keys: (keyof RecipeVersion)[] = [
      'id', 'recipeId', 'label', 'constraints', 'rationale',
      'diff', 'ingredients', 'steps', 'servings', 'source', 'createdAt',
    ];
    for (const key of keys) {
      expect(v).toHaveProperty(key);
    }
  });
});
