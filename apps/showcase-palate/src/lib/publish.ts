// palate. — publish / discover model + sanitizer (pure; no UI, no network).
//
// Privacy-first: nothing here touches the network. `sanitizeRecipeForPublish`
// produces an allowlisted payload — by construction it can only carry the
// fields named below, so a future field added to Recipe/RecipeVersion cannot
// silently leak. In particular it EXCLUDES: cook notes (opt-in only), the
// external source URL, meal plans, taste profile, shopping state, the AI
// `rationale` text (can echo a private prompt), and private constraint kinds
// (allergy/budget/macros/taste/skill/on-hand → medical, financial, personal).

import type { Recipe, RecipeVersion, Ingredient, Step, Constraint, ConstraintKind } from './recipe-types.ts';
import { makeRecipe, makeVersion } from './recipe-types.ts';
import type { PalateState } from './types.ts';
import { versionChain } from './lineage.ts';
import { newId } from './id.ts';

/**
 * Constraint kinds that are safe to publish — recipe attributes, not facts
 * about the cook. Everything else (allergy=medical, budget=financial,
 * macros=health, taste/skill=personal, on-hand=private pantry) is dropped.
 */
export const SAFE_CONSTRAINT_KINDS: ReadonlySet<ConstraintKind> = new Set<ConstraintKind>([
  'diet', 'time', 'equipment', 'servings', 'cuisine', 'leftovers', 'unit-system', 'mood',
]);

export interface PublishedNote {
  body: string;
  rating?: number;
}

export interface PublishedLineage {
  /** Number of versions from root → this version (inclusive). */
  depth: number;
  /** Number of remixes applied from the root (depth - 1, never negative). */
  remixCount: number;
}

export interface PublishedRatingStats {
  sum: number;
  count: number;
  avg: number;
}

export interface PublishedRecipe {
  id: string;
  sourceRecipeId: string;
  sourceVersionId: string;
  title: string;
  servings: number;
  ingredients: Ingredient[];
  steps: Step[];
  tags: string[];
  constraints: Constraint[];
  lineageSummary: PublishedLineage;
  authorDisplayName: string;
  ratingStats: PublishedRatingStats;
  cookCount: number;
  importCount: number;
  notes: PublishedNote[];
  createdAt: number;
  updatedAt: number;
}

export interface SanitizeOptions {
  /** CookNotes the user explicitly opted to include (by id). Default: none. */
  includeNoteIds?: string[];
  /** The candidate notes to draw includeNoteIds from (the recipe's own notes). */
  cookNotes?: { id: string; body: string; rating?: number }[];
  authorDisplayName?: string;
}

/** Deep-copy ingredient/step arrays so the published payload shares no refs. */
function cloneIngredients(items: Ingredient[]): Ingredient[] {
  return items.map((i) => ({ ...i }));
}
function cloneSteps(items: Step[]): Step[] {
  return items.map((s) => ({ ...s }));
}

/** Keep only publish-safe constraint kinds (drops medical/financial/personal). */
export function safeConstraints(constraints: Constraint[]): Constraint[] {
  return constraints.filter((c) => SAFE_CONSTRAINT_KINDS.has(c.kind)).map((c) => ({ ...c }));
}

/**
 * Build the public, allowlisted core of a published recipe from a recipe +
 * version. Pure. Content (ingredients/steps/servings/constraints) comes from
 * the version snapshot; title/tags from the recipe. Counts default to 0.
 * Never reads `Recipe.source`, `rationale`, or any PalateState private field.
 */
export function sanitizeRecipeForPublish(
  recipe: Recipe,
  version: RecipeVersion,
  options: SanitizeOptions = {},
  lineageSummary: PublishedLineage = { depth: 1, remixCount: 0 },
): PublishedRecipe {
  const includeIds = new Set(options.includeNoteIds ?? []);
  const candidateNotes = options.cookNotes ?? [];
  const notes: PublishedNote[] = candidateNotes
    .filter((n) => includeIds.has(n.id))
    .map((n) => (n.rating !== undefined ? { body: n.body, rating: n.rating } : { body: n.body }));

  const now = recipe.updatedAt;
  return {
    id: newId(),
    sourceRecipeId: recipe.id,
    sourceVersionId: version.id,
    title: recipe.title,
    servings: version.servings,
    ingredients: cloneIngredients(version.ingredients),
    steps: cloneSteps(version.steps),
    tags: [...recipe.tags],
    constraints: safeConstraints(version.constraints),
    lineageSummary,
    authorDisplayName: options.authorDisplayName?.trim() || 'anonymous',
    ratingStats: { sum: 0, count: 0, avg: 0 },
    cookCount: 0,
    importCount: 0,
    notes,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Assemble a PublishedRecipe from a recipe + version in a PalateState, deriving
 * the lineage summary (counts only — no free text that could echo a prompt) and
 * restricting opt-in note candidates to the recipe's own notes. Throws on a
 * missing recipe/version (caller should have a valid selection).
 */
export function buildPublishedFromVersion(
  state: PalateState,
  recipeId: string,
  versionId: string,
  options: Omit<SanitizeOptions, 'cookNotes'> = {},
): PublishedRecipe {
  const recipe = state.recipes.find((r) => r.id === recipeId);
  if (!recipe) throw new Error(`buildPublishedFromVersion: recipe "${recipeId}" not found`);
  const version = state.recipeVersions.find((v) => v.id === versionId && v.recipeId === recipeId);
  if (!version) throw new Error(`buildPublishedFromVersion: version "${versionId}" not found`);

  const chain = versionChain(state.recipeVersions, versionId);
  const depth = chain.length || 1;
  const lineageSummary: PublishedLineage = { depth, remixCount: Math.max(0, depth - 1) };

  const ownNotes = state.cookNotes.filter((n) => n.recipeId === recipeId);
  return sanitizeRecipeForPublish(recipe, version, { ...options, cookNotes: ownNotes }, lineageSummary);
}

/**
 * Turn a discovered PublishedRecipe into a fresh LOCAL recipe + its root
 * version (new ids throughout) so it becomes an editable seed on this device.
 * Pure — returns the new objects; caller merges into state. Drops the source
 * URL (never present on a published recipe anyway) and all server counts.
 */
export function importPublishedAsLocal(published: PublishedRecipe): {
  recipe: Recipe;
  rootVersion: RecipeVersion;
} {
  const ingredients = published.ingredients.map((i) => ({ ...i, id: newId() }));
  const steps = published.steps.map((s) => ({ ...s, id: newId() }));
  const recipe = makeRecipe({
    title: published.title,
    servings: published.servings,
    ingredients,
    steps,
    tags: [...published.tags],
  });
  const rootVersion = makeVersion({
    id: recipe.rootVersionId,
    recipeId: recipe.id,
    parentVersionId: undefined,
    label: 'Imported',
    constraints: published.constraints.map((c) => ({ ...c })),
    rationale: 'Imported from Discover',
    ingredients: ingredients.map((i) => ({ ...i })),
    steps: steps.map((s) => ({ ...s })),
    servings: published.servings,
    source: 'manual',
  });
  return { recipe, rootVersion };
}

export type LeaderboardSort = 'most-cooked' | 'most-remixed' | 'highest-rated' | 'newest';

/**
 * Sort published rows for a leaderboard. Pure (does not mutate input) and
 * deterministic + tie-safe: equal primary scores fall back to createdAt desc,
 * then id asc, so the order is stable regardless of input order.
 */
export function scorePublished(rows: PublishedRecipe[], sort: LeaderboardSort): PublishedRecipe[] {
  const tie = (a: PublishedRecipe, b: PublishedRecipe) =>
    b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const primary = (r: PublishedRecipe): number => {
    switch (sort) {
      case 'most-cooked': return r.cookCount;
      case 'most-remixed': return r.importCount; // remix = imported & reworked elsewhere
      case 'highest-rated': return r.ratingStats.count > 0 ? r.ratingStats.avg : -1;
      case 'newest': return r.createdAt;
    }
  };
  return [...rows].sort((a, b) => {
    if (sort === 'newest') return tie(a, b);
    const d = primary(b) - primary(a);
    if (d !== 0) return d;
    // highest-rated: more ratings breaks an equal-average tie before recency.
    if (sort === 'highest-rated') {
      const c = b.ratingStats.count - a.ratingStats.count;
      if (c !== 0) return c;
    }
    return tie(a, b);
  });
}
