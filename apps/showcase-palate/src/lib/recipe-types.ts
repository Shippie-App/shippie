// palate. — recipe domain types
import { newId } from './id.ts';

export type Unit =
  | 'g' | 'kg' | 'ml' | 'l' | 'tsp' | 'tbsp' | 'cup' | 'oz' | 'lb' | 'piece'
  | string;

export interface Ingredient {
  id: string;
  name: string;
  qty?: number;
  unit?: Unit;
  note?: string;
  sortOrder: number;
}

export interface Step {
  id: string;
  text: string;
  sortOrder: number;
  timerSeconds?: number;
}

export interface Recipe {
  id: string;
  title: string;
  servings: number;
  ingredients: Ingredient[];
  steps: Step[];
  tags: string[];
  source?: string;
  createdAt: number;
  updatedAt: number;
  rootVersionId: string; // first version id
}

export type ConstraintKind =
  | 'diet' | 'allergy' | 'on-hand' | 'time' | 'equipment' | 'servings'
  | 'skill' | 'budget' | 'taste' | 'cuisine' | 'leftovers' | 'macros'
  | 'unit-system' | 'mood';

export type Mood = 'comfort' | 'light' | 'quick' | 'fancy' | 'use-what-i-have';

export interface Constraint {
  kind: ConstraintKind;
  value: string | number;
}

export interface RecipeDiff {
  ingredientsAdded: string[];
  ingredientsRemoved: string[];
  ingredientsChanged: { name: string; from: string; to: string }[];
  stepsChanged: { index: number; from: string; to: string }[];
}

export interface RecipeVersion {
  id: string;
  recipeId: string;
  parentVersionId?: string;
  label: string;
  constraints: Constraint[];
  rationale: string;
  diff: RecipeDiff;
  ingredients: Ingredient[];
  steps: Step[];
  servings: number;
  source: 'manual' | 'deterministic' | 'ai';
  createdAt: number;
}

export interface CookNote {
  id: string;
  recipeId: string;
  versionId?: string;
  body: string;
  rating?: number;
  createdAt: number;
}

/** A thing the user has on hand — keyed by canonical ingredient identity. */
export interface PantryItem {
  id: string;
  /** Canonical ingredient id (from canonicalize) — what shopping subtracts against. */
  ingredientId: string;
  /** Display name (the user's wording). */
  name: string;
  /** Aisle/category for grouping. */
  category: string;
  qty?: number;
  unit?: Unit;
  addedAt: number;
}

export interface MealPlan {
  id: string;
  range: { start: string; end: string };
  entries: { date: string; recipeId: string; versionId?: string }[];
}

export interface TasteProfile {
  diet: string[];
  allergies: string[];
  dislikes: string[];
  cuisinesLoved: string[];
  equipment: string[];
  skill: 'beginner' | 'home' | 'confident';
  defaultServings: number;
  macros?: { kcal?: number; protein?: number };
  budget?: 'thrifty' | 'standard' | 'splurge';
}

// ─── factories ───────────────────────────────────────────────────────────────

const EMPTY_DIFF: RecipeDiff = {
  ingredientsAdded: [],
  ingredientsRemoved: [],
  ingredientsChanged: [],
  stepsChanged: [],
};

export function makeRecipe(partial: Partial<Recipe> & { title: string }): Recipe {
  const now = Date.now();
  const id = partial.id ?? newId();
  return {
    id,
    title: partial.title,
    servings: partial.servings ?? 2,
    ingredients: partial.ingredients ?? [],
    steps: partial.steps ?? [],
    tags: partial.tags ?? [],
    source: partial.source,
    createdAt: partial.createdAt ?? now,
    updatedAt: partial.updatedAt ?? now,
    rootVersionId: partial.rootVersionId ?? newId(),
  };
}

export function makeVersion(
  partial: Partial<RecipeVersion> & {
    recipeId: string;
    label: string;
    ingredients: Ingredient[];
    steps: Step[];
    servings: number;
  },
): RecipeVersion {
  const now = Date.now();
  return {
    id: partial.id ?? newId(),
    recipeId: partial.recipeId,
    parentVersionId: partial.parentVersionId,
    label: partial.label,
    constraints: partial.constraints ?? [],
    rationale: partial.rationale ?? 'Original',
    diff: partial.diff ?? { ingredientsAdded: [], ingredientsRemoved: [], ingredientsChanged: [], stepsChanged: [] },
    ingredients: partial.ingredients,
    steps: partial.steps,
    servings: partial.servings,
    source: partial.source ?? 'manual',
    createdAt: partial.createdAt ?? now,
  };
}
