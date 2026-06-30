/**
 * palate. — intent payload shape tests
 *
 * The intent broadcast mechanism calls:
 *   shippie.intent.broadcast(name, payloadArray)
 *
 * These tests assert the pure payload-builder functions exported from
 * src/lib/intents.ts that App.tsx uses when constructing broadcast arguments
 * for recipe-saved, recipe-remixed, and shopping-list intents.
 */

import { describe, expect, it } from 'bun:test';
import type { Recipe, RecipeVersion, MealPlan } from '../lib/types.ts';
import { shoppingListRows, recipeSavedPayload, recipeRemixedPayload, mealPlannedPayload, planShoppingListRows } from '../lib/intents.ts';
import { addEntry, removeEntry } from '../lib/plan.ts';

// ── factories ─────────────────────────────────────────────────────────────────

function makeRecipe(): Recipe {
  return {
    id: 'r1',
    title: 'Shortbread',
    servings: 4,
    ingredients: [],
    steps: [],
    tags: [],
    rootVersionId: 'v1',
    createdAt: 0,
    updatedAt: 0,
  };
}

function makeVersion(overrides?: Partial<RecipeVersion>): RecipeVersion {
  return {
    id: 'v2',
    recipeId: 'r1',
    parentVersionId: 'v1',
    label: 'Dairy-free',
    constraints: [{ kind: 'diet', value: 'dairy-free' }],
    rationale: 'Swapped butter → olive oil.',
    diff: {
      ingredientsAdded: [],
      ingredientsRemoved: ['butter'],
      ingredientsChanged: [],
      stepsChanged: [],
    },
    ingredients: [
      { id: 'i1', name: 'olive oil', qty: 80, unit: 'ml', sortOrder: 0 },
      { id: 'i2', name: 'flour', qty: 200, unit: 'g', sortOrder: 1 },
    ],
    steps: [],
    servings: 4,
    source: 'deterministic',
    createdAt: 1000,
    ...overrides,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('recipeSavedPayload', () => {
  it('returns an array with one object containing id and title', () => {
    const recipe = makeRecipe();
    const payload = recipeSavedPayload(recipe);
    expect(payload).toHaveLength(1);
    expect(payload[0]!.id).toBe('r1');
    expect(payload[0]!.title).toBe('Shortbread');
  });

  it('payload object has exactly id and title keys', () => {
    const recipe = makeRecipe();
    const payload = recipeSavedPayload(recipe);
    const keys = Object.keys(payload[0]!).sort();
    expect(keys).toEqual(['id', 'title']);
  });
});

describe('recipeRemixedPayload', () => {
  it('returns an array with one object containing recipeId, versionId, label', () => {
    const version = makeVersion();
    const payload = recipeRemixedPayload(version);
    expect(payload).toHaveLength(1);
    expect(payload[0]!.recipeId).toBe('r1');
    expect(payload[0]!.versionId).toBe('v2');
    expect(payload[0]!.label).toBe('Dairy-free');
  });

  it('payload object has exactly recipeId, versionId, label keys', () => {
    const version = makeVersion();
    const payload = recipeRemixedPayload(version);
    const keys = Object.keys(payload[0]!).sort();
    expect(keys).toEqual(['label', 'recipeId', 'versionId']);
  });
});

describe('shoppingListRows', () => {
  it('returns one row per ingredient', () => {
    const version = makeVersion();
    const rows = shoppingListRows(version);
    expect(rows).toHaveLength(2);
  });

  it('rows contain item, quantity, unit, source, list', () => {
    const version = makeVersion();
    const rows = shoppingListRows(version);
    expect(rows[0]!.item).toBe('olive oil');
    expect(rows[0]!.quantity).toBe(80);
    expect(rows[0]!.unit).toBe('ml');
    expect(rows[0]!.source).toBe('palate');
    expect(rows[0]!.list).toBe('Dairy-free');
    expect(rows[1]!.item).toBe('flour');
    expect(rows[1]!.quantity).toBe(200);
    expect(rows[1]!.unit).toBe('g');
  });

  it('returns empty array when version has no ingredients', () => {
    const version = makeVersion({ ingredients: [] });
    const rows = shoppingListRows(version);
    expect(rows).toHaveLength(0);
  });

  it('quantity and unit are undefined when ingredient has none', () => {
    const version = makeVersion({
      ingredients: [
        { id: 'i1', name: 'salt', sortOrder: 0 },
      ],
    });
    const rows = shoppingListRows(version);
    expect(rows[0]!.item).toBe('salt');
    expect(rows[0]!.quantity).toBeUndefined();
    expect(rows[0]!.unit).toBeUndefined();
    expect(rows[0]!.source).toBe('palate');
  });

  it('list field matches version.label', () => {
    const version = makeVersion({ label: 'Vegan twist' });
    const rows = shoppingListRows(version);
    expect(rows[0]!.list).toBe('Vegan twist');
  });
});

// ── mealPlannedPayload ────────────────────────────────────────────────────────

function makePlan(overrides?: Partial<MealPlan>): MealPlan {
  return {
    id: 'plan1',
    range: { start: '2026-06-25', end: '2026-06-28' },
    entries: [
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2', versionId: 'v2' },
    ],
    ...overrides,
  };
}

describe('mealPlannedPayload', () => {
  it('returns one object per plan entry', () => {
    const plan = makePlan();
    const payload = mealPlannedPayload(plan);
    expect(payload).toHaveLength(2);
  });

  it('each row has planId, date, recipeId', () => {
    const plan = makePlan();
    const payload = mealPlannedPayload(plan);
    expect(payload[0]!.planId).toBe('plan1');
    expect(payload[0]!.date).toBe('2026-06-25');
    expect(payload[0]!.recipeId).toBe('r1');
  });

  it('includes versionId when the entry has one', () => {
    const plan = makePlan();
    const payload = mealPlannedPayload(plan);
    expect(payload[1]!.versionId).toBe('v2');
  });

  it('omits versionId when the entry has none', () => {
    const plan = makePlan();
    const payload = mealPlannedPayload(plan);
    expect('versionId' in payload[0]!).toBe(false);
  });

  it('returns an empty array when the plan has no entries', () => {
    const plan = makePlan({ entries: [] });
    const payload = mealPlannedPayload(plan);
    expect(payload).toHaveLength(0);
  });

  it('payload count equals plan entry count after addEntry — guards against double-apply', () => {
    // A zero-entry plan gains exactly 1 entry after addEntry; payload must be 1 not 2.
    const base = makePlan({ entries: [] });
    const newEntry = { date: '2026-06-27', recipeId: 'r3' };
    const updated = addEntry(base, newEntry);
    expect(updated.entries).toHaveLength(1);
    const payload = mealPlannedPayload(updated);
    expect(payload).toHaveLength(1); // double-apply would give 2
  });

  it('payload count equals plan entry count after removeEntry — guards against double-apply', () => {
    // A 2-entry plan loses exactly 1 after removeEntry; payload must be 1 not 0.
    const base = makePlan(); // 2 entries
    const updated = removeEntry(base, 0);
    expect(updated.entries).toHaveLength(1);
    const payload = mealPlannedPayload(updated);
    expect(payload).toHaveLength(1); // double-apply would give 0
  });
});

// ── planShoppingListRows ──────────────────────────────────────────────────────

describe('planShoppingListRows', () => {
  it('converts aggregated shopping items to ShoppingListRow format', () => {
    const items = [
      { item: 'flour', qty: 350, unit: 'g', sources: ['Banana Bread', 'Shortbread'] },
      { item: 'salt', sources: ['Salad'] },
    ];
    const rows = planShoppingListRows(items, 'plan1');
    expect(rows).toHaveLength(2);
  });

  it('maps item → item, qty → quantity, unit → unit', () => {
    const items = [{ item: 'flour', qty: 350, unit: 'g', sources: ['Banana Bread'] }];
    const rows = planShoppingListRows(items, 'plan1');
    expect(rows[0]!.item).toBe('flour');
    expect(rows[0]!.quantity).toBe(350);
    expect(rows[0]!.unit).toBe('g');
  });

  it('source is always palate', () => {
    const items = [{ item: 'flour', qty: 200, unit: 'g', sources: ['Bread'] }];
    const rows = planShoppingListRows(items, 'plan1');
    expect(rows[0]!.source).toBe('palate');
  });

  it('list field includes the planId', () => {
    const items = [{ item: 'flour', qty: 200, unit: 'g', sources: ['Bread'] }];
    const rows = planShoppingListRows(items, 'plan1');
    expect(rows[0]!.list).toContain('plan1');
  });

  it('handles items without qty or unit', () => {
    const items = [{ item: 'salt', sources: ['Salad'] }];
    const rows = planShoppingListRows(items, 'plan1');
    expect(rows[0]!.item).toBe('salt');
    expect(rows[0]!.quantity).toBeUndefined();
    expect(rows[0]!.unit).toBeUndefined();
  });

  it('returns empty array for empty items', () => {
    const rows = planShoppingListRows([], 'plan1');
    expect(rows).toHaveLength(0);
  });
});
