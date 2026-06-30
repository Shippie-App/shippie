// palate. — intent payload-builder functions
// Exported so they can be unit-tested and called from App.tsx.

import type { Recipe, RecipeVersion, MealPlan } from './types.ts';

/** One row in the shopping-list intent payload — one entry per ingredient. */
export interface ShoppingListRow {
  item: string;
  quantity: number | undefined;
  unit: string | undefined;
  source: 'palate';
  list: string;
}

/**
 * Build a flat array of shopping-list rows from a recipe version's
 * ingredient list. Each ingredient becomes one row tagged with
 * source='palate' and list=version.label.
 *
 * Suitable for: shippie.intent.broadcast('shopping-list', shoppingListRows(v))
 */
export function shoppingListRows(version: RecipeVersion): ShoppingListRow[] {
  return version.ingredients.map((ing) => ({
    item: ing.name,
    quantity: ing.qty,
    unit: ing.unit,
    source: 'palate' as const,
    list: version.label,
  }));
}

/** Payload for the 'recipe-saved' intent — fires when a new recipe is captured. */
export function recipeSavedPayload(recipe: Recipe): { id: string; title: string }[] {
  return [{ id: recipe.id, title: recipe.title }];
}

/** Payload for the 'recipe-remixed' intent — fires when a remix version is saved. */
export function recipeRemixedPayload(version: RecipeVersion): {
  recipeId: string;
  versionId: string;
  label: string;
}[] {
  return [{ recipeId: version.recipeId, versionId: version.id, label: version.label }];
}

// ─── meal planner intents ─────────────────────────────────────────────────────

/** One row in the 'meal-planned' intent payload — one object per plan entry. */
export interface MealPlannedEntry {
  planId: string;
  date: string;
  recipeId: string;
  versionId?: string;
}

/**
 * Build the payload for the 'meal-planned' intent.
 * Fires whenever plan entries change (add or remove).
 *
 * Suitable for: shippie.intent.broadcast('meal-planned', mealPlannedPayload(plan))
 */
export function mealPlannedPayload(plan: MealPlan): MealPlannedEntry[] {
  return plan.entries.map((e) => ({
    planId: plan.id,
    date: e.date,
    recipeId: e.recipeId,
    ...(e.versionId != null ? { versionId: e.versionId } : {}),
  }));
}

/**
 * Convert aggregated shopping-list items (from buildShoppingList) into
 * ShoppingListRow format for the 'shopping-list' intent.
 *
 * Suitable for: shippie.intent.broadcast('shopping-list', planShoppingListRows(items, planId))
 */
export function planShoppingListRows(
  items: { item: string; qty?: number; unit?: string; sources: string[] }[],
  planId: string,
): ShoppingListRow[] {
  return items.map((it) => ({
    item: it.item,
    quantity: it.qty,
    unit: it.unit,
    source: 'palate' as const,
    list: `meal-plan:${planId}`,
  }));
}
