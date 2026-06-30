/**
 * palate. — plan.ts unit tests
 *
 * Covers: buildShoppingList, planEntriesByDay, createPlan, addEntry, removeEntry.
 */

import { describe, it, expect } from 'bun:test';
import type { MealPlan, Recipe, RecipeVersion } from './recipe-types.ts';
import {
  buildShoppingList,
  planEntriesByDay,
  createPlan,
  addEntry,
  removeEntry,
} from './plan.ts';

// ── factories ─────────────────────────────────────────────────────────────────

function makeRecipe(id: string, title: string, rootVersionId: string): Recipe {
  return {
    id,
    title,
    servings: 4,
    ingredients: [],
    steps: [],
    tags: [],
    rootVersionId,
    createdAt: 0,
    updatedAt: 0,
  };
}

function makeVersion(
  id: string,
  recipeId: string,
  ingredients: { name: string; qty?: number; unit?: string }[],
): RecipeVersion {
  return {
    id,
    recipeId,
    label: 'Original',
    constraints: [],
    rationale: '',
    diff: {
      ingredientsAdded: [],
      ingredientsRemoved: [],
      ingredientsChanged: [],
      stepsChanged: [],
    },
    ingredients: ingredients.map((ing, i) => ({
      id: `${id}-i${i}`,
      name: ing.name,
      qty: ing.qty,
      unit: ing.unit,
      sortOrder: i,
    })),
    steps: [],
    servings: 4,
    source: 'manual',
    createdAt: 0,
  };
}

function makePlan(entries: MealPlan['entries']): MealPlan {
  return {
    id: 'p1',
    range: { start: '2026-06-25', end: '2026-06-28' },
    entries,
  };
}

// ── buildShoppingList ─────────────────────────────────────────────────────────

describe('buildShoppingList', () => {
  it('merges and sums same-name ingredients with matching units', () => {
    const r1 = makeRecipe('r1', 'Banana Bread', 'v1');
    const r2 = makeRecipe('r2', 'Shortbread', 'v2');
    const v1 = makeVersion('v1', 'r1', [
      { name: 'flour', qty: 200, unit: 'g' },
      { name: 'sugar', qty: 100, unit: 'g' },
    ]);
    const v2 = makeVersion('v2', 'r2', [
      { name: 'flour', qty: 150, unit: 'g' },
      { name: 'butter', qty: 120, unit: 'g' },
    ]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2' },
    ]);

    const list = buildShoppingList(plan, [r1, r2], [v1, v2]);
    const flour = list.find((i) => i.item.toLowerCase() === 'flour');
    expect(flour).toBeDefined();
    expect(flour!.qty).toBe(350); // 200 + 150
    expect(flour!.unit).toBe('g');
  });

  it('populates sources with deduplicated recipe titles', () => {
    const r1 = makeRecipe('r1', 'Banana Bread', 'v1');
    const r2 = makeRecipe('r2', 'Shortbread', 'v2');
    const v1 = makeVersion('v1', 'r1', [{ name: 'flour', qty: 200, unit: 'g' }]);
    const v2 = makeVersion('v2', 'r2', [{ name: 'flour', qty: 150, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2' },
    ]);

    const list = buildShoppingList(plan, [r1, r2], [v1, v2]);
    const flour = list.find((i) => i.item.toLowerCase() === 'flour');
    expect(flour!.sources).toContain('Banana Bread');
    expect(flour!.sources).toContain('Shortbread');
    // Deduplicated — no repeated title
    expect(flour!.sources).toHaveLength(2);
  });

  it('deduplicates sources even when the same recipe appears multiple times in the plan', () => {
    // Two entries for the same recipe — sources should still be deduplicated
    const r1 = makeRecipe('r1', 'Pasta', 'v1');
    const v1 = makeVersion('v1', 'r1', [{ name: 'pasta', qty: 100, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r1' },
    ]);

    const list = buildShoppingList(plan, [r1], [v1]);
    const pasta = list.find((i) => i.item === 'pasta');
    expect(pasta!.qty).toBe(200); // 100 + 100
    expect(pasta!.sources).toEqual(['Pasta']); // deduplicated
  });

  it('merges CONVERTIBLE mismatched units into one row (ml + cup → one, via conversion)', () => {
    const r1 = makeRecipe('r1', 'Pancakes', 'v1');
    const r2 = makeRecipe('r2', 'Brownies', 'v2');
    const v1 = makeVersion('v1', 'r1', [{ name: 'milk', qty: 200, unit: 'ml' }]);
    const v2 = makeVersion('v2', 'r2', [{ name: 'milk', qty: 1, unit: 'cup' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2' },
    ]);

    const list = buildShoppingList(plan, [r1, r2], [v1, v2]);
    const milkRows = list.filter((i) => i.item.toLowerCase() === 'milk');
    expect(milkRows).toHaveLength(1); // ml + cup are both volume → merged
    expect(milkRows[0]!.unit).toBe('ml');
    expect(milkRows[0]!.qty).toBeCloseTo(200 + 236.59, 0); // 1 cup ≈ 236.59 ml
    expect(milkRows[0]!.sources.sort()).toEqual(['Brownies', 'Pancakes']);
  });

  it('keeps GENUINELY non-convertible units as separate rows (pieces vs grams)', () => {
    const r1 = makeRecipe('r1', 'Soup', 'v1');
    const r2 = makeRecipe('r2', 'Roast', 'v2');
    const v1 = makeVersion('v1', 'r1', [{ name: 'garlic', qty: 2, unit: 'piece' }]);
    const v2 = makeVersion('v2', 'r2', [{ name: 'garlic', qty: 30, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2' },
    ]);
    const list = buildShoppingList(plan, [r1, r2], [v1, v2]);
    const garlic = list.filter((i) => i.item.toLowerCase() === 'garlic');
    expect(garlic).toHaveLength(2); // piece ↔ g not convertible → honest separate rows
    const pieceRow = garlic.find((g) => g.unit === 'piece');
    const gRow = garlic.find((g) => g.unit === 'g');
    expect(pieceRow!.sources).toEqual(['Soup']);
    expect(gRow!.sources).toEqual(['Roast']);
  });

  it('merges by CANONICAL identity (all-purpose flour + plain flour → one row)', () => {
    const r1 = makeRecipe('r1', 'A', 'v1');
    const r2 = makeRecipe('r2', 'B', 'v2');
    const v1 = makeVersion('v1', 'r1', [{ name: 'all-purpose flour', qty: 100, unit: 'g' }]);
    const v2 = makeVersion('v2', 'r2', [{ name: 'plain flour', qty: 150, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2' },
    ]);
    const list = buildShoppingList(plan, [r1, r2], [v1, v2]);
    const flour = list.filter((i) => i.ingredientId === 'flour');
    expect(flour).toHaveLength(1);
    expect(flour[0]!.qty).toBe(250);
    expect(flour[0]!.category).toBe('dry-goods');
  });

  it('subtracts the pantry (have ≥ need → dropped; partial → reduced)', () => {
    const r1 = makeRecipe('r1', 'Cake', 'v1');
    const v1 = makeVersion('v1', 'r1', [
      { name: 'flour', qty: 300, unit: 'g' },
      { name: 'sugar', qty: 100, unit: 'g' },
    ]);
    const plan = makePlan([{ date: '2026-06-25', recipeId: 'r1' }]);
    const list = buildShoppingList(plan, [r1], [v1], {
      pantry: [
        { ingredientId: 'flour', qty: 100, unit: 'g' }, // partial
        { ingredientId: 'sugar', qty: 500, unit: 'g' },  // fully covered
      ],
    });
    const flour = list.find((i) => i.ingredientId === 'flour');
    const sugar = list.find((i) => i.ingredientId === 'sugar');
    expect(flour!.qty).toBe(200); // 300 − 100
    expect(sugar).toBeUndefined(); // covered → dropped
  });

  it('populates sources for a single-recipe plan', () => {
    const r1 = makeRecipe('r1', 'Carrot Cake', 'v1');
    const v1 = makeVersion('v1', 'r1', [{ name: 'flour', qty: 300, unit: 'g' }]);
    const plan = makePlan([{ date: '2026-06-25', recipeId: 'r1' }]);

    const list = buildShoppingList(plan, [r1], [v1]);
    const flour = list.find((i) => i.item.toLowerCase() === 'flour');
    expect(flour!.sources).toEqual(['Carrot Cake']);
  });

  it('uses versionId ingredients when an entry specifies a version', () => {
    const r1 = makeRecipe('r1', 'Pasta', 'v1');
    const v1 = makeVersion('v1', 'r1', [{ name: 'pasta', qty: 200, unit: 'g' }]);
    // Remix version with gf pasta
    const v2 = makeVersion('v2', 'r1', [{ name: 'gf pasta', qty: 200, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1', versionId: 'v2' },
    ]);

    const list = buildShoppingList(plan, [r1], [v1, v2]);
    const items = list.map((i) => i.item);
    expect(items).not.toContain('pasta');
    expect(items).toContain('gf pasta');
  });

  it('falls back to root version when versionId not found', () => {
    const r1 = makeRecipe('r1', 'Pasta', 'v1');
    const v1 = makeVersion('v1', 'r1', [{ name: 'pasta', qty: 200, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1', versionId: 'v-missing' },
    ]);

    const list = buildShoppingList(plan, [r1], [v1]);
    // Falls back to root version v1
    expect(list.find((i) => i.item === 'pasta')).toBeDefined();
  });

  it('returns an empty list for an empty plan', () => {
    const list = buildShoppingList(makePlan([]), [], []);
    expect(list).toHaveLength(0);
  });

  it('handles an ingredient with no qty or unit', () => {
    const r1 = makeRecipe('r1', 'Salad', 'v1');
    const v1 = makeVersion('v1', 'r1', [{ name: 'salt' }]);
    const plan = makePlan([{ date: '2026-06-25', recipeId: 'r1' }]);

    const list = buildShoppingList(plan, [r1], [v1]);
    expect(list[0]!.item).toBe('salt');
    expect(list[0]!.qty).toBeUndefined();
    expect(list[0]!.unit).toBeUndefined();
    expect(list[0]!.sources).toEqual(['Salad']);
  });

  it('normalises name casing for merging (Flour == flour)', () => {
    const r1 = makeRecipe('r1', 'Bread', 'v1');
    const r2 = makeRecipe('r2', 'Cake', 'v2');
    const v1 = makeVersion('v1', 'r1', [{ name: 'Flour', qty: 200, unit: 'g' }]);
    const v2 = makeVersion('v2', 'r2', [{ name: 'flour', qty: 100, unit: 'g' }]);
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-26', recipeId: 'r2' },
    ]);

    const list = buildShoppingList(plan, [r1, r2], [v1, v2]);
    const flourRows = list.filter((i) => i.item.toLowerCase() === 'flour');
    expect(flourRows).toHaveLength(1); // merged
    expect(flourRows[0]!.qty).toBe(300); // 200 + 100
  });

  it('skips entries whose recipe is not in the recipes array', () => {
    const plan = makePlan([{ date: '2026-06-25', recipeId: 'missing-id' }]);
    const list = buildShoppingList(plan, [], []);
    expect(list).toHaveLength(0);
  });
});

// ── planEntriesByDay ──────────────────────────────────────────────────────────

describe('planEntriesByDay', () => {
  it('groups entries under their date key', () => {
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-25', recipeId: 'r2' },
      { date: '2026-06-26', recipeId: 'r3' },
    ]);

    const byDay = planEntriesByDay(plan);
    expect(byDay.get('2026-06-25')).toHaveLength(2);
    expect(byDay.get('2026-06-26')).toHaveLength(1);
  });

  it('preserves entry order within a day', () => {
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
      { date: '2026-06-25', recipeId: 'r2' },
    ]);

    const byDay = planEntriesByDay(plan);
    const entries = byDay.get('2026-06-25')!;
    expect(entries[0]!.recipeId).toBe('r1');
    expect(entries[1]!.recipeId).toBe('r2');
  });

  it('returns an empty map for an empty plan', () => {
    const plan = makePlan([]);
    const byDay = planEntriesByDay(plan);
    expect(byDay.size).toBe(0);
  });

  it('only has keys for dates that have entries', () => {
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1' },
    ]);

    const byDay = planEntriesByDay(plan);
    expect(byDay.has('2026-06-25')).toBe(true);
    expect(byDay.has('2026-06-26')).toBe(false);
  });

  it('includes versionId when present', () => {
    const plan = makePlan([
      { date: '2026-06-25', recipeId: 'r1', versionId: 'v2' },
    ]);

    const byDay = planEntriesByDay(plan);
    expect(byDay.get('2026-06-25')![0]!.versionId).toBe('v2');
  });
});

// ── createPlan ────────────────────────────────────────────────────────────────

describe('createPlan', () => {
  it('creates a plan with the given range and no entries', () => {
    const plan = createPlan({ start: '2026-06-25', end: '2026-07-01' });
    expect(plan.range.start).toBe('2026-06-25');
    expect(plan.range.end).toBe('2026-07-01');
    expect(plan.entries).toHaveLength(0);
  });

  it('assigns a non-empty string id', () => {
    const plan = createPlan({ start: '2026-06-25', end: '2026-07-01' });
    expect(typeof plan.id).toBe('string');
    expect(plan.id.length).toBeGreaterThan(0);
  });

  it('creates unique ids for successive plans', () => {
    const p1 = createPlan({ start: '2026-06-25', end: '2026-06-30' });
    const p2 = createPlan({ start: '2026-06-25', end: '2026-06-30' });
    expect(p1.id).not.toBe(p2.id);
  });
});

// ── addEntry ──────────────────────────────────────────────────────────────────

describe('addEntry', () => {
  it('returns a new plan with the entry appended', () => {
    const plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    const updated = addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    expect(updated.entries).toHaveLength(1);
    expect(updated.entries[0]!.recipeId).toBe('r1');
  });

  it('does not mutate the original plan', () => {
    const plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    expect(plan.entries).toHaveLength(0);
  });

  it('preserves existing entries', () => {
    let plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    plan = addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    plan = addEntry(plan, { date: '2026-06-26', recipeId: 'r2' });
    expect(plan.entries).toHaveLength(2);
    expect(plan.entries[0]!.recipeId).toBe('r1');
    expect(plan.entries[1]!.recipeId).toBe('r2');
  });

  it('preserves optional versionId', () => {
    const plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    const updated = addEntry(plan, { date: '2026-06-25', recipeId: 'r1', versionId: 'v2' });
    expect(updated.entries[0]!.versionId).toBe('v2');
  });
});

// ── removeEntry ───────────────────────────────────────────────────────────────

describe('removeEntry', () => {
  it('removes the entry at the specified index', () => {
    let plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    plan = addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    plan = addEntry(plan, { date: '2026-06-26', recipeId: 'r2' });
    const updated = removeEntry(plan, 0);
    expect(updated.entries).toHaveLength(1);
    expect(updated.entries[0]!.recipeId).toBe('r2');
  });

  it('removes the last entry when index is end of array', () => {
    let plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    plan = addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    plan = addEntry(plan, { date: '2026-06-26', recipeId: 'r2' });
    const updated = removeEntry(plan, 1);
    expect(updated.entries).toHaveLength(1);
    expect(updated.entries[0]!.recipeId).toBe('r1');
  });

  it('does not mutate the original plan', () => {
    let plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    plan = addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    removeEntry(plan, 0);
    expect(plan.entries).toHaveLength(1);
  });

  it('returns a plan with no entries when removing from a single-entry plan', () => {
    let plan = createPlan({ start: '2026-06-25', end: '2026-06-27' });
    plan = addEntry(plan, { date: '2026-06-25', recipeId: 'r1' });
    const updated = removeEntry(plan, 0);
    expect(updated.entries).toHaveLength(0);
  });
});
