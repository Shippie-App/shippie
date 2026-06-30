// palate. — version lineage tests (TDD)
import { describe, test, expect } from 'bun:test';
import { createRootVersion, addVersion, versionChain, restoreVersion, chainHasOrphan } from './lineage.ts';
import { makeRecipe } from './recipe-types.ts';
import type { Ingredient, Step } from './recipe-types.ts';
import { newId } from './id.ts';

// ─── helpers ────────────────────────────────────────────────────────────────

function ing(name: string, qty?: number, unit?: string): Ingredient {
  return { id: newId(), name, qty, unit, sortOrder: 0 };
}

function stp(text: string, i = 0): Step {
  return { id: newId(), text, sortOrder: i };
}

const BASE_RECIPE = makeRecipe({
  title: 'Simple Bread',
  servings: 4,
  ingredients: [ing('flour', 400, 'g'), ing('water', 300, 'ml'), ing('salt', 8, 'g')],
  steps: [stp('Mix flour, water, salt.', 0), stp('Bake at 200°C for 30 min.', 1)],
});

// ─── createRootVersion ───────────────────────────────────────────────────────

describe('createRootVersion', () => {
  test('creates a version with the recipe id', () => {
    const v = createRootVersion(BASE_RECIPE);
    expect(v.recipeId).toBe(BASE_RECIPE.id);
  });

  test('root version has no parentVersionId', () => {
    const v = createRootVersion(BASE_RECIPE);
    expect(v.parentVersionId).toBeUndefined();
  });

  test('root version id matches recipe.rootVersionId', () => {
    const v = createRootVersion(BASE_RECIPE);
    expect(v.id).toBe(BASE_RECIPE.rootVersionId);
  });

  test('root version inherits recipe ingredients, steps, servings', () => {
    const v = createRootVersion(BASE_RECIPE);
    expect(v.ingredients).toEqual(BASE_RECIPE.ingredients);
    expect(v.steps).toEqual(BASE_RECIPE.steps);
    expect(v.servings).toBe(BASE_RECIPE.servings);
  });

  test('root version diff is empty', () => {
    const v = createRootVersion(BASE_RECIPE);
    expect(v.diff.ingredientsAdded).toHaveLength(0);
    expect(v.diff.ingredientsRemoved).toHaveLength(0);
    expect(v.diff.ingredientsChanged).toHaveLength(0);
    expect(v.diff.stepsChanged).toHaveLength(0);
  });

  test('root version source is "manual"', () => {
    const v = createRootVersion(BASE_RECIPE);
    expect(v.source).toBe('manual');
  });
});

// ─── addVersion ─────────────────────────────────────────────────────────────

describe('addVersion', () => {
  const root = createRootVersion(BASE_RECIPE);

  test('new version links to parent via parentVersionId', () => {
    const newIngs = [ing('flour', 200, 'g'), ing('water', 150, 'ml'), ing('salt', 4, 'g')];
    const newSteps = [stp('Mix flour, water, salt.', 0), stp('Bake at 200°C for 30 min.', 1)];
    const v2 = addVersion(
      [root],
      root,
      { ingredients: newIngs, steps: newSteps, servings: 2, constraints: [{ kind: 'servings', value: 2 }], rationale: 'Halved', source: 'deterministic' },
    );

    expect(v2.parentVersionId).toBe(root.id);
  });

  test('returned version is appended to a new array (original unchanged)', () => {
    const versions = [root];
    const v2 = addVersion(versions, root, {
      ingredients: root.ingredients,
      steps: root.steps,
      servings: root.servings,
      constraints: [],
      rationale: 'No change',
      source: 'manual',
    });

    // versions array still has only root
    expect(versions).toHaveLength(1);
    // v2 is a separate object
    expect(v2.id).not.toBe(root.id);
  });

  test('diff is auto-computed from parent → new ingredients/steps', () => {
    const newIngs = [ing('flour', 200, 'g'), ing('water', 150, 'ml'), ing('salt', 4, 'g')];
    const v2 = addVersion([root], root, {
      ingredients: newIngs,
      steps: root.steps,
      servings: 2,
      constraints: [],
      rationale: 'Scale down',
      source: 'deterministic',
    });

    // All three ingredients changed quantity
    expect(v2.diff.ingredientsChanged).toHaveLength(3);
    expect(v2.diff.stepsChanged).toHaveLength(0);
  });

  test('new version recipeId matches parent recipeId', () => {
    const v2 = addVersion([root], root, {
      ingredients: root.ingredients,
      steps: root.steps,
      servings: root.servings,
      constraints: [],
      rationale: 'Test',
      source: 'manual',
    });

    expect(v2.recipeId).toBe(root.recipeId);
  });
});

// ─── versionChain ───────────────────────────────────────────────────────────

describe('versionChain', () => {
  const root = createRootVersion(BASE_RECIPE);
  const v2 = addVersion([root], root, {
    ingredients: [ing('flour', 200, 'g'), ing('water', 150, 'ml'), ing('salt', 4, 'g')],
    steps: root.steps,
    servings: 2,
    constraints: [],
    rationale: 'Half',
    source: 'deterministic',
  });
  const v3 = addVersion([root, v2], v2, {
    ingredients: [ing('flour', 200, 'g'), ing('water', 150, 'ml'), ing('olive oil', 10, 'ml')],
    steps: root.steps,
    servings: 2,
    constraints: [{ kind: 'diet', value: 'dairy-free' }],
    rationale: 'Dairy-free swap',
    source: 'deterministic',
  });
  const allVersions = [root, v2, v3];

  test('chain for root version contains just the root', () => {
    const chain = versionChain(allVersions, root.id);
    expect(chain).toHaveLength(1);
    expect(chain[0]!.id).toBe(root.id);
  });

  test('chain for leaf is ordered root→leaf', () => {
    const chain = versionChain(allVersions, v3.id);
    expect(chain).toHaveLength(3);
    expect(chain[0]!.id).toBe(root.id);
    expect(chain[1]!.id).toBe(v2.id);
    expect(chain[2]!.id).toBe(v3.id);
  });

  test('chain for middle node is root→middle', () => {
    const chain = versionChain(allVersions, v2.id);
    expect(chain).toHaveLength(2);
    expect(chain[0]!.id).toBe(root.id);
    expect(chain[1]!.id).toBe(v2.id);
  });

  test('chain for unknown id returns empty array', () => {
    const chain = versionChain(allVersions, 'nonexistent-id');
    expect(chain).toHaveLength(0);
  });
});

// ─── chainHasOrphan ──────────────────────────────────────────────────────────

describe('chainHasOrphan', () => {
  const root = createRootVersion(BASE_RECIPE);
  const v2 = addVersion([root], root, {
    ingredients: [ing('flour', 200, 'g')],
    steps: root.steps,
    servings: 2,
    constraints: [],
    rationale: 'Half',
    source: 'deterministic',
  });
  const v3 = addVersion([root, v2], v2, {
    ingredients: [ing('flour', 200, 'g'), ing('olive oil', 10, 'ml')],
    steps: root.steps,
    servings: 2,
    constraints: [],
    rationale: 'Dairy-free',
    source: 'deterministic',
  });

  test('false for a complete chain back to a true root', () => {
    expect(chainHasOrphan([root, v2, v3], v3.id)).toBe(false);
  });

  test('false for the root itself', () => {
    expect(chainHasOrphan([root, v2, v3], root.id)).toBe(false);
  });

  test('true when an ancestor is missing from the array', () => {
    // v2 (the parent of v3) is absent → v3's lineage is broken
    expect(chainHasOrphan([root, v3], v3.id)).toBe(true);
  });

  test('false for an unknown id (nothing to walk, not an orphaned ancestor)', () => {
    expect(chainHasOrphan([root, v2, v3], 'nonexistent-id')).toBe(false);
  });

  test('versionChain stays incomplete while chainHasOrphan flags the break', () => {
    // versionChain stops early on the broken link, returning only the reachable tail.
    const chain = versionChain([root, v3], v3.id);
    expect(chain).toHaveLength(1);
    expect(chain[0]!.id).toBe(v3.id);
    expect(chainHasOrphan([root, v3], v3.id)).toBe(true);
  });
});

// ─── restoreVersion ─────────────────────────────────────────────────────────

describe('restoreVersion', () => {
  const root = createRootVersion(BASE_RECIPE);
  const scaledIngs = [ing('flour', 200, 'g'), ing('water', 150, 'ml'), ing('salt', 4, 'g')];
  const v2 = addVersion([root], root, {
    ingredients: scaledIngs,
    steps: root.steps,
    servings: 2,
    constraints: [],
    rationale: 'Scaled down',
    source: 'deterministic',
  });
  const allVersions = [root, v2];

  /** Unwrap a successful restore; fails the test if it returned not-ok. */
  function ok(versionId: string, versions = allVersions) {
    const result = restoreVersion(BASE_RECIPE, versions, versionId);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok restore');
    return result.version;
  }

  test('returns a NEW version (different id) cloning the old version content', () => {
    const restored = ok(root.id);
    expect(restored.id).not.toBe(root.id);
    expect(restored.id).not.toBe(v2.id);
    expect(restored.ingredients).toEqual(root.ingredients);
    expect(restored.steps).toEqual(root.steps);
    expect(restored.servings).toBe(root.servings);
  });

  test('restored version parent is the CURRENT latest version (v2)', () => {
    // Must point to v2, not root — history is non-destructive
    expect(ok(root.id).parentVersionId).toBe(v2.id);
  });

  test('does NOT mutate the existing versions array', () => {
    const snapshot = allVersions.map((v) => ({ ...v }));
    restoreVersion(BASE_RECIPE, allVersions, root.id);

    expect(allVersions).toHaveLength(snapshot.length);
    for (let i = 0; i < snapshot.length; i++) {
      expect(allVersions[i]!.id).toBe(snapshot[i]!.id);
    }
  });

  test('restoring v2 from a 3-version chain still creates a new leaf', () => {
    const v3 = addVersion([root, v2], v2, {
      ingredients: [ing('flour', 200, 'g'), ing('water', 150, 'ml'), ing('olive oil', 10, 'ml')],
      steps: root.steps,
      servings: 2,
      constraints: [{ kind: 'diet', value: 'dairy-free' }],
      rationale: 'Dairy-free',
      source: 'deterministic',
    });
    const allV = [root, v2, v3];

    const restored = ok(v2.id, allV);
    expect(restored.id).not.toBe(v2.id);
    expect(restored.parentVersionId).toBe(v3.id);
    expect(restored.ingredients).toEqual(v2.ingredients);
  });

  test('restored version label contains "Restored"', () => {
    expect(ok(root.id).label.toLowerCase()).toContain('restored');
  });

  test('restored version source is "manual"', () => {
    expect(ok(root.id).source).toBe('manual');
  });

  test('does NOT throw on a missing/orphaned version — returns ok:false', () => {
    expect(() =>
      restoreVersion(BASE_RECIPE, allVersions, 'nonexistent-version-id'),
    ).not.toThrow();
    const result = restoreVersion(BASE_RECIPE, allVersions, 'nonexistent-version-id');
    expect(result).toEqual({ ok: false, reason: 'version-unavailable', versionId: 'nonexistent-version-id' });
  });

  test('does NOT throw on an empty versions array', () => {
    expect(() => restoreVersion(BASE_RECIPE, [], root.id)).not.toThrow();
    const result = restoreVersion(BASE_RECIPE, [], root.id);
    expect(result.ok).toBe(false);
  });

  test('restore is append-only / non-destructive (caller appends the new leaf)', () => {
    const versions = [root, v2];
    const before = versions.map((v) => v.id);
    const restored = ok(root.id, versions);
    const after = [...versions, restored]; // simulate the caller appending
    // Every prior version survives in order; exactly one new leaf added.
    expect(after.slice(0, before.length).map((v) => v.id)).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    expect(after[after.length - 1]!.id).toBe(restored.id);
  });

  test('does NOT mutate existing versions nested arrays (reference + length check)', () => {
    const originalIngs0 = allVersions[0]!.ingredients;
    const originalIngs1 = allVersions[1]!.ingredients;
    const len0 = originalIngs0.length;
    const len1 = originalIngs1.length;

    restoreVersion(BASE_RECIPE, allVersions, root.id);

    expect(allVersions[0]!.ingredients).toBe(originalIngs0);
    expect(allVersions[1]!.ingredients).toBe(originalIngs1);
    expect(allVersions[0]!.ingredients).toHaveLength(len0);
    expect(allVersions[1]!.ingredients).toHaveLength(len1);
  });
});
