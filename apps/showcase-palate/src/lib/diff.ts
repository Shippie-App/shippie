// palate. — recipe diff
import type { Ingredient, Step, RecipeDiff } from './recipe-types.ts';

/** Normalize an ingredient name for comparison: trim + lowercase. */
function normName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Format a quantity+unit pair as a human-readable string.
 * Returns '' when neither is present.
 */
function fmtQty(ing: Ingredient): string {
  const parts: string[] = [];
  if (ing.qty !== undefined) parts.push(String(ing.qty));
  if (ing.unit !== undefined) parts.push(ing.unit);
  return parts.join(' ');
}

/**
 * Diff two recipe snapshots at the field level.
 *
 * Ingredients are matched by normalized name (trim + lowercase).
 * - `ingredientsAdded`   — names present in `next` but not `base`
 * - `ingredientsRemoved` — names present in `base` but not `next`
 * - `ingredientsChanged` — present in both but qty or unit differ; carries
 *                          `{ name, from, to }` formatted strings.
 *
 * Steps are compared positionally (by sort index within each array).
 * - `stepsChanged` — index where text differs; `from`/`to` are the raw texts
 *   (empty string when a step was added or removed at that position).
 */
export function diffRecipe(
  base: { ingredients: Ingredient[]; steps: Step[] },
  next: { ingredients: Ingredient[]; steps: Step[] },
): RecipeDiff {
  // ── ingredients ─────────────────────────────────────────────────────────

  // Build a name→ingredient map for each side
  const baseMap = new Map<string, Ingredient>();
  for (const ing of base.ingredients) {
    baseMap.set(normName(ing.name), ing);
  }

  const nextMap = new Map<string, Ingredient>();
  for (const ing of next.ingredients) {
    nextMap.set(normName(ing.name), ing);
  }

  const ingredientsAdded: string[] = [];
  const ingredientsRemoved: string[] = [];
  const ingredientsChanged: RecipeDiff['ingredientsChanged'] = [];

  // Names only in next → added
  for (const [key, nextIng] of nextMap) {
    if (!baseMap.has(key)) {
      ingredientsAdded.push(nextIng.name.trim());
    }
  }

  // Names only in base → removed; names in both → check for qty/unit change
  for (const [key, baseIng] of baseMap) {
    const nextIng = nextMap.get(key);
    if (!nextIng) {
      ingredientsRemoved.push(baseIng.name.trim());
    } else {
      const fromStr = fmtQty(baseIng);
      const toStr = fmtQty(nextIng);
      if (fromStr !== toStr) {
        ingredientsChanged.push({
          name: baseIng.name.trim(),
          from: fromStr,
          to: toStr,
        });
      }
    }
  }

  // ── steps ────────────────────────────────────────────────────────────────

  const stepsChanged: RecipeDiff['stepsChanged'] = [];
  const maxLen = Math.max(base.steps.length, next.steps.length);

  for (let i = 0; i < maxLen; i++) {
    const fromText = base.steps[i]?.text ?? '';
    const toText = next.steps[i]?.text ?? '';
    if (fromText !== toText) {
      stepsChanged.push({ index: i, from: fromText, to: toText });
    }
  }

  return { ingredientsAdded, ingredientsRemoved, ingredientsChanged, stepsChanged };
}
