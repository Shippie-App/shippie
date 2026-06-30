// palate. — meal plan helpers + shopping-list aggregation

import type { MealPlan, Recipe, RecipeVersion, Ingredient, Unit } from './recipe-types.ts';
import { newId } from './id.ts';
import { canonicalize, convertQty } from './ingredients.ts';

export type PlanEntry = MealPlan['entries'][number];

// ─── types ────────────────────────────────────────────────────────────────────

export interface ShoppingListItem {
  /** Display name (original casing of first occurrence). */
  item: string;
  qty?: number;
  unit?: string;
  /** Deduplicated list of recipe titles that contribute this ingredient. */
  sources: string[];
  /** Canonical ingredient id (groups merging + pantry subtraction). */
  ingredientId?: string;
  /** Aisle/category for grouping (produce, dairy-eggs, dry-goods, …). */
  category?: string;
}

/** What the user already has — subtracted from the shopping list when supplied. */
export interface PantryLine {
  ingredientId: string;
  qty?: number;
  unit?: Unit;
}

export interface ShoppingOptions {
  pantry?: PantryLine[];
}

// ─── buildShoppingList ────────────────────────────────────────────────────────

/**
 * Build an aggregated shopping list from a meal plan.
 *
 * v2 — ingredient-aware:
 * - Ingredients are merged by CANONICAL identity (so "all-purpose flour" and
 *   "plain flour" combine), not raw name.
 * - Quantities in DIFFERENT but CONVERTIBLE units are converted and summed
 *   (250 g + 1 cup flour → one row, via density). Genuinely non-convertible
 *   units within the same ingredient (e.g. 2 pieces vs 100 g) stay as separate
 *   rows — honest, not forced.
 * - Each row carries its aisle `category` + canonical `ingredientId`.
 * - When `opts.pantry` is supplied, what you already have is subtracted
 *   (need = required − have); fully-covered items drop off the list.
 */
export function buildShoppingList(
  plan: MealPlan,
  recipes: Recipe[],
  versions: RecipeVersion[],
  opts: ShoppingOptions = {},
): ShoppingListItem[] {
  type Tagged = Ingredient & { recipeTitle: string };
  const tagged: Tagged[] = [];

  for (const entry of plan.entries) {
    const recipe = recipes.find((r) => r.id === entry.recipeId);
    if (!recipe) continue;

    let ingredients: Ingredient[];
    if (entry.versionId) {
      const ver = versions.find((v) => v.id === entry.versionId);
      if (ver) {
        ingredients = ver.ingredients;
      } else {
        const rootVer = versions.find((v) => v.id === recipe.rootVersionId);
        ingredients = rootVer ? rootVer.ingredients : recipe.ingredients;
      }
    } else {
      const rootVer = versions.find((v) => v.id === recipe.rootVersionId);
      ingredients = rootVer ? rootVer.ingredients : recipe.ingredients;
    }

    for (const ing of ingredients) {
      tagged.push({ ...ing, recipeTitle: recipe.title });
    }
  }

  // A "bucket" is one output row: a canonical ingredient in a specific unit
  // family. Items whose units convert into an existing bucket fold into it;
  // otherwise they open a new bucket under the same ingredient id.
  interface Bucket extends ShoppingListItem {
    density?: number;
  }
  const buckets: Bucket[] = [];

  for (const ing of tagged) {
    const c = canonicalize(ing.name);
    // Find an existing bucket for this ingredient whose qty we can reconcile.
    const candidate = buckets.find((b) => {
      if (b.ingredientId !== c.id) return false;
      if (ing.qty == null || ing.unit == null) return b.unit == null || canMerge(ing, b, c.densityGPerMl);
      if (b.qty == null || b.unit == null) return false;
      return canMerge(ing, b, c.densityGPerMl);
    });

    if (candidate) {
      if (ing.qty != null && ing.unit != null && candidate.qty != null && candidate.unit != null) {
        const converted = convertQty(ing.qty, ing.unit, candidate.unit as Unit, c.densityGPerMl);
        if (converted != null) candidate.qty = round(candidate.qty + converted);
      }
      if (!candidate.sources.includes(ing.recipeTitle)) candidate.sources.push(ing.recipeTitle);
    } else {
      buckets.push({
        item: ing.name, // preserve the user's wording
        qty: ing.qty,
        unit: ing.unit,
        sources: [ing.recipeTitle],
        ingredientId: c.id,
        category: c.category,
        density: c.densityGPerMl,
      });
    }
  }

  // Subtract the pantry (what the user already has) per canonical ingredient.
  const result: ShoppingListItem[] = [];
  for (const b of buckets) {
    const { density, ...row } = b;
    const have = (opts.pantry ?? []).filter((p) => p.ingredientId === b.ingredientId);
    if (have.length && row.qty != null && row.unit != null) {
      let remaining = row.qty;
      for (const p of have) {
        if (p.qty == null) { remaining = 0; break; } // have it, qty unknown → assume covered
        const inUnit = p.unit ? convertQty(p.qty, p.unit, row.unit as Unit, density) : p.qty;
        if (inUnit != null) remaining -= inUnit;
      }
      if (remaining <= 0) continue; // fully covered — drop it
      row.qty = round(remaining);
    } else if (have.length && row.qty == null) {
      // Required with no quantity, but the user has it → drop.
      continue;
    }
    result.push(row);
  }
  return result;
}

/** Can `ing`'s qty be converted into bucket `b`'s unit (for summing)? */
function canMerge(ing: Ingredient, b: ShoppingListItem, density?: number): boolean {
  if (ing.unit == null && b.unit == null) return true;
  if (ing.qty == null || ing.unit == null || b.unit == null) return false;
  return convertQty(ing.qty, ing.unit, b.unit as Unit, density) != null;
}

/** Round to 2dp to avoid float dust from unit conversions. */
function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// ─── planEntriesByDay ─────────────────────────────────────────────────────────

/**
 * Group plan entries by date string (YYYY-MM-DD).
 * Returns a Map keyed by date; each value is the slice of entries for that day
 * in their original order.
 */
export function planEntriesByDay(plan: MealPlan): Map<string, PlanEntry[]> {
  const map = new Map<string, PlanEntry[]>();
  for (const entry of plan.entries) {
    const existing = map.get(entry.date);
    if (existing) {
      existing.push(entry);
    } else {
      map.set(entry.date, [entry]);
    }
  }
  return map;
}

// ─── plan mutations (pure) ────────────────────────────────────────────────────

/** Create a new empty meal plan spanning the given date range. */
export function createPlan(range: { start: string; end: string }): MealPlan {
  return { id: newId(), range, entries: [] };
}

/** Return a new plan with `entry` appended — does NOT mutate the original. */
export function addEntry(plan: MealPlan, entry: PlanEntry): MealPlan {
  return { ...plan, entries: [...plan.entries, entry] };
}

/** Return a new plan with the entry at `index` removed — does NOT mutate the original. */
export function removeEntry(plan: MealPlan, index: number): MealPlan {
  return { ...plan, entries: plan.entries.filter((_, i) => i !== index) };
}
