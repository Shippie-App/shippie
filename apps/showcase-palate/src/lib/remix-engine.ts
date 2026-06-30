// palate. — deterministic remix engine (pure, no side effects)

import type { Recipe, Ingredient, Step, Constraint } from './recipe-types.ts';
import { substitute, type SubChange } from './substitutions.ts';

// ─── Conversion table ─────────────────────────────────────────────────────────

interface UnitConversion {
  toUnit: string;
  factor: number; // multiply qty by this to get toUnit qty
}

/**
 * Conversion factors:
 *   g   ↔ oz  : 28.35 g per oz
 *   kg  ↔ lb  : 453.59 g per lb  →  1 kg = 1000/453.59 ≈ 2.205 lb
 *   ml  ↔ cup : 236.6 ml per cup
 *   l   ↔ cup : 1000 ml/l / 236.6 ml/cup ≈ 4.227 cups per litre
 */
const METRIC_TO_IMPERIAL: Record<string, UnitConversion> = {
  g:  { toUnit: 'oz',  factor: 1 / 28.35 },
  kg: { toUnit: 'lb',  factor: 1000 / 453.59 },
  ml: { toUnit: 'cup', factor: 1 / 236.6 },
  l:  { toUnit: 'cup', factor: 1000 / 236.6 },
};

const IMPERIAL_TO_METRIC: Record<string, UnitConversion> = {
  oz:  { toUnit: 'g',  factor: 28.35 },
  lb:  { toUnit: 'g',  factor: 453.59 },
  cup: { toUnit: 'ml', factor: 236.6 },
};

// ─── scaleRecipe ─────────────────────────────────────────────────────────────

/**
 * Scale all ingredient quantities proportionally to targetServings.
 * Ingredients without a qty pass through unchanged.
 * Steps are not modified (they are textual and unit-agnostic at this level).
 */
export function scaleRecipe(
  r: Recipe,
  targetServings: number,
): { ingredients: Ingredient[]; servings: number } {
  const ratio = targetServings / r.servings;
  const ingredients = r.ingredients.map((ing): Ingredient => {
    if (ing.qty == null) return { ...ing };
    return { ...ing, qty: ing.qty * ratio };
  });
  return { ingredients, servings: targetServings };
}

// ─── convertUnits ────────────────────────────────────────────────────────────

/**
 * Convert ingredient units between metric and imperial.
 * Non-convertible units (piece, tsp, tbsp, and any unknown) pass through unchanged.
 * Ingredients without a qty pass through unchanged.
 */
export function convertUnits(
  ings: Ingredient[],
  system: 'metric' | 'imperial',
): Ingredient[] {
  const table = system === 'imperial' ? METRIC_TO_IMPERIAL : IMPERIAL_TO_METRIC;
  return ings.map((ing): Ingredient => {
    if (ing.qty == null || ing.unit == null) return { ...ing };
    const conv = table[ing.unit];
    if (!conv) return { ...ing };
    return { ...ing, qty: ing.qty * conv.factor, unit: conv.toUnit };
  });
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function reconcileStepText(steps: Step[], changes: SubChange[]): Step[] {
  if (changes.length === 0) return steps.map((s) => ({ ...s }));
  return steps.map((step) => {
    let text = step.text;
    for (const change of changes) {
      text = text.replace(new RegExp(`\\b${escapeRegex(change.from)}\\b`, 'gi'), change.to);
    }
    return { ...step, text };
  });
}

// ─── applyConstraints ────────────────────────────────────────────────────────

/**
 * Compose deterministic transforms for a set of constraints:
 *   1. Scale if a `servings` constraint is present.
 *   2. Substitute for diet/allergy constraints.
 *
 * Returns new ingredients + steps (steps are unchanged at this level) + servings
 * + a plain-language rationale string listing every change made.
 */
export function applyConstraints(
  r: Recipe,
  constraints: Constraint[],
): { ingredients: Ingredient[]; steps: Step[]; servings: number; rationale: string } {
  const rationaleParts: string[] = [];

  // 1. Scale ─────────────────────────────────────────────────────────────────
  const servingsConstraint = constraints.find((c) => c.kind === 'servings');
  let { ingredients, servings } = servingsConstraint
    ? scaleRecipe(r, Number(servingsConstraint.value))
    : { ingredients: r.ingredients.map((i) => ({ ...i })), servings: r.servings };

  if (servingsConstraint) {
    rationaleParts.push(`Scaled to ${servings} serving${servings === 1 ? '' : 's'}.`);
  }

  // 2. Unit system ───────────────────────────────────────────────────────────
  const unitSystemConstraint = constraints.find((c) => c.kind === 'unit-system');
  if (unitSystemConstraint) {
    ingredients = convertUnits(ingredients, unitSystemConstraint.value as 'metric' | 'imperial');
    rationaleParts.push(`Converted to ${unitSystemConstraint.value}.`);
  }

  // 3. Substitute diet / allergy ─────────────────────────────────────────────
  const { ingredients: substituted, changes } = substitute(ingredients, constraints);
  ingredients = substituted;

  for (const ch of changes) {
    rationaleParts.push(`Swapped ${ch.from} → ${ch.to}: ${ch.note}.`);
  }

  // 4. Rationale ─────────────────────────────────────────────────────────────
  const rationale =
    rationaleParts.length > 0 ? rationaleParts.join(' ') : 'No changes applied.';

  return { ingredients, steps: reconcileStepText(r.steps, changes), servings, rationale };
}
