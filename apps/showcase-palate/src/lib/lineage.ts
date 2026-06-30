// palate. — version lineage helpers
import type { Recipe, RecipeVersion, Ingredient, Step, Constraint } from './recipe-types.ts';
import { makeVersion } from './recipe-types.ts';
import { diffRecipe } from './diff.ts';

/** Applied snapshot that is turned into a new version node. */
export interface AppliedSnapshot {
  ingredients: Ingredient[];
  steps: Step[];
  servings: number;
  constraints: Constraint[];
  rationale: string;
  source: 'manual' | 'deterministic' | 'ai';
  label?: string;
}

/**
 * Create the root version for a recipe.
 * The root version id matches `recipe.rootVersionId` and has no parent.
 */
export function createRootVersion(r: Recipe): RecipeVersion {
  return makeVersion({
    id: r.rootVersionId,
    recipeId: r.id,
    parentVersionId: undefined,
    label: 'Original',
    constraints: [],
    rationale: 'Original',
    ingredients: r.ingredients,
    steps: r.steps,
    servings: r.servings,
    source: 'manual',
  });
}

/**
 * Build a new version node linked to `parent`.
 *
 * The diff is computed automatically from parent→applied state.
 * Returns ONLY the new `RecipeVersion`; callers decide whether to append it
 * to their array (function is pure — it does not mutate `versions`).
 *
 * @param _versions — Reserved for future cross-version validation; currently ignored.
 */
export function addVersion(
  _versions: RecipeVersion[],
  parent: RecipeVersion,
  applied: AppliedSnapshot,
): RecipeVersion {
  const diff = diffRecipe(
    { ingredients: parent.ingredients, steps: parent.steps },
    { ingredients: applied.ingredients, steps: applied.steps },
  );

  return makeVersion({
    recipeId: parent.recipeId,
    parentVersionId: parent.id,
    label: applied.label ?? applied.rationale,
    constraints: applied.constraints,
    rationale: applied.rationale,
    diff,
    ingredients: applied.ingredients,
    steps: applied.steps,
    servings: applied.servings,
    source: applied.source,
  });
}

/**
 * Walk the parent chain and return the ancestry from root → `versionId`
 * (inclusive, root first).
 *
 * Returns an empty array if `versionId` is not found in `versions`.
 */
export function versionChain(versions: RecipeVersion[], versionId: string): RecipeVersion[] {
  const byId = new Map<string, RecipeVersion>();
  for (const v of versions) byId.set(v.id, v);

  const target = byId.get(versionId);
  if (!target) return [];

  const chain: RecipeVersion[] = [];
  let current: RecipeVersion | undefined = target;

  // Walk backwards root→leaf by building the path then reversing
  while (current) {
    chain.unshift(current);
    current = current.parentVersionId ? byId.get(current.parentVersionId) : undefined;
  }

  return chain;
}

/**
 * Result of a restore attempt. Never throws on a missing/orphaned version —
 * callers branch on `ok` and render an honest "version unavailable" state
 * instead of crashing.
 */
export type RestoreVersionResult =
  | { ok: true; version: RecipeVersion }
  | { ok: false; reason: 'version-unavailable'; versionId: string };

/**
 * Restore an older version NON-DESTRUCTIVELY.
 *
 * Creates a NEW version whose content mirrors `versionId` but whose parent
 * is the CURRENT latest version in the array (preserves history).
 * Never mutates `versions`. If the requested version (or the array) is missing,
 * returns `{ ok: false, reason: 'version-unavailable' }` instead of throwing —
 * a deleted parent/orphaned id must degrade gracefully, not crash the app.
 */
export function restoreVersion(
  r: Recipe,
  versions: RecipeVersion[],
  versionId: string,
): RestoreVersionResult {
  const byId = new Map<string, RecipeVersion>();
  for (const v of versions) byId.set(v.id, v);

  const target = byId.get(versionId);
  if (!target || versions.length === 0) {
    return { ok: false, reason: 'version-unavailable', versionId };
  }

  // The current tip is the version with the highest createdAt timestamp.
  // Falls back to the last element on exact ties (preserves insertion-order behaviour
  // for ordered inputs while being robust against out-of-order arrays).
  const currentTip = versions.reduce((best, v) => (v.createdAt >= best.createdAt ? v : best));

  const diff = diffRecipe(
    { ingredients: currentTip.ingredients, steps: currentTip.steps },
    { ingredients: target.ingredients, steps: target.steps },
  );

  const restored = makeVersion({
    recipeId: r.id,
    parentVersionId: currentTip.id,
    label: `Restored: ${target.label}`,
    constraints: [],
    rationale: `Restored to version "${target.label}"`,
    diff,
    ingredients: target.ingredients,
    steps: target.steps,
    servings: target.servings,
    source: 'manual',
  });
  return { ok: true, version: restored };
}

/**
 * True when walking the parent chain from `versionId` hits a version whose
 * `parentVersionId` points at a version absent from `versions` (an orphaned
 * ancestor — e.g. a deleted parent). False when the chain reaches a true root
 * (no parent) or when `versionId` itself is unknown. Additive sibling to
 * `versionChain` — its `RecipeVersion[]` contract is unchanged.
 */
export function chainHasOrphan(versions: RecipeVersion[], versionId: string): boolean {
  const byId = new Map<string, RecipeVersion>();
  for (const v of versions) byId.set(v.id, v);

  let current = byId.get(versionId);
  while (current) {
    if (current.parentVersionId === undefined) return false; // reached a true root
    const parent = byId.get(current.parentVersionId);
    if (!parent) return true; // parent referenced but missing → orphaned ancestor
    current = parent;
  }
  return false; // unknown id → no chain to orphan
}
