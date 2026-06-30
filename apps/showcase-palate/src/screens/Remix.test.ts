import { describe, expect, it } from 'bun:test';
import { buildRemixPreview, remixSourceLabel } from './Remix.tsx';
import { addVersion } from '../lib/lineage.ts';
import type { Recipe, RecipeVersion } from '../lib/types.ts';
import type { Constraint, Ingredient, Step } from '../lib/recipe-types.ts';

// ── minimal factories ─────────────────────────────────────────────────────────

function makeIngredient(
  id: string,
  name: string,
  qty?: number,
  unit?: string,
): Ingredient {
  return { id, name, qty, unit, sortOrder: 0 };
}

function makeStep(id: string, text: string): Step {
  return { id, text, sortOrder: 0 };
}

function makeRecipe(overrides?: Partial<Recipe>): Recipe {
  return {
    id: 'r1',
    title: 'Test Recipe',
    servings: 4,
    ingredients: [
      makeIngredient('i1', 'butter', 100, 'g'),
      makeIngredient('i2', 'flour', 200, 'g'),
    ],
    steps: [makeStep('s1', 'Mix everything together.')],
    tags: [],
    rootVersionId: 'v1',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function makeRootVersion(recipe: Recipe): RecipeVersion {
  return {
    id: recipe.rootVersionId,
    recipeId: recipe.id,
    label: 'Original',
    constraints: [],
    rationale: 'Original',
    diff: {
      ingredientsAdded: [],
      ingredientsRemoved: [],
      ingredientsChanged: [],
      stepsChanged: [],
    },
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    servings: recipe.servings,
    source: 'manual',
    createdAt: 0,
  };
}

// ── buildRemixPreview tests ───────────────────────────────────────────────────

describe('buildRemixPreview', () => {
  it('returns ingredients, steps, rationale, diff from applyConstraints + diffRecipe', () => {
    const recipe = makeRecipe();
    const preview = buildRemixPreview(recipe, []);
    expect(preview).toHaveProperty('ingredients');
    expect(preview).toHaveProperty('steps');
    expect(preview).toHaveProperty('rationale');
    expect(preview).toHaveProperty('diff');
  });

  it('scales servings via a servings constraint', () => {
    const recipe = makeRecipe();
    const constraints: Constraint[] = [{ kind: 'servings', value: 2 }];
    const preview = buildRemixPreview(recipe, constraints);
    // butter 100g for 4 → 50g for 2
    const butter = preview.ingredients.find((i) => i.name === 'butter');
    expect(butter?.qty).toBeCloseTo(50, 5);
    expect(preview.rationale).toContain('2 serving');
  });

  it('dairy-free constraint swaps butter and records it in diff', () => {
    const recipe = makeRecipe();
    const constraints: Constraint[] = [{ kind: 'diet', value: 'dairy-free' }];
    const preview = buildRemixPreview(recipe, constraints);
    // butter should be swapped (removed or changed in diff)
    const butterRemoved = preview.diff.ingredientsRemoved.some((n: string) =>
      n.toLowerCase().includes('butter'),
    );
    const butterChanged = preview.diff.ingredientsChanged.some((ch: { name: string; from: string; to: string }) =>
      ch.name.toLowerCase().includes('butter'),
    );
    expect(butterRemoved || butterChanged).toBe(true);
  });

  it('diff reflects ingredient quantity changes from scaling', () => {
    const recipe = makeRecipe();
    const constraints: Constraint[] = [{ kind: 'servings', value: 8 }];
    const preview = buildRemixPreview(recipe, constraints);
    // flour 200g for 4 → 400g for 8
    const flourChanged = preview.diff.ingredientsChanged.find((ch: { name: string; from: string; to: string }) =>
      ch.name.toLowerCase().includes('flour'),
    );
    expect(flourChanged).toBeDefined();
    expect(flourChanged?.to).toContain('400');
  });

  it('no-op constraints produce empty diff', () => {
    // passing empty constraints leaves everything unchanged
    const recipe = makeRecipe();
    const preview = buildRemixPreview(recipe, []);
    expect(preview.diff.ingredientsAdded).toHaveLength(0);
    expect(preview.diff.ingredientsRemoved).toHaveLength(0);
    expect(preview.diff.ingredientsChanged).toHaveLength(0);
    expect(preview.diff.stepsChanged).toHaveLength(0);
  });
});

// ── addVersion (save remix) tests ─────────────────────────────────────────────

describe('saving a remix via addVersion', () => {
  it('creates a new version with source=deterministic linked to parent', () => {
    const recipe = makeRecipe();
    const root = makeRootVersion(recipe);
    const constraints: Constraint[] = [{ kind: 'servings', value: 2 }];
    const preview = buildRemixPreview(recipe, constraints);

    const newVersion = addVersion([], root, {
      ingredients: preview.ingredients,
      steps: preview.steps,
      servings: 2,
      constraints,
      rationale: preview.rationale,
      source: 'deterministic',
    });

    expect(newVersion.source).toBe('deterministic');
    expect(newVersion.parentVersionId).toBe(root.id);
    expect(newVersion.recipeId).toBe(recipe.id);
    expect(newVersion.constraints).toEqual(constraints);
  });

  it('new version id is different from parent id', () => {
    const recipe = makeRecipe();
    const root = makeRootVersion(recipe);
    const preview = buildRemixPreview(recipe, []);
    const newVersion = addVersion([], root, {
      ingredients: preview.ingredients,
      steps: preview.steps,
      servings: recipe.servings,
      constraints: [],
      rationale: 'Manual tweak',
      source: 'deterministic',
    });
    expect(newVersion.id).not.toBe(root.id);
  });
});

// ── remixSourceLabel tests ────────────────────────────────────────────────────

describe('remixSourceLabel', () => {
  it('returns "AI" for ai source', () => {
    expect(remixSourceLabel('ai')).toBe('AI');
  });

  it('returns "Local" for deterministic source', () => {
    expect(remixSourceLabel('deterministic')).toBe('Local');
  });
});
