// palate. — substitution rules (pure, no side effects)

import type { Ingredient, Constraint, ConstraintKind } from './recipe-types.ts';

// ─── SubRule ─────────────────────────────────────────────────────────────────

export interface SubRule {
  /** Regex matched against ingredient name (case-insensitive). */
  match: RegExp;
  /** Constraint kinds that can activate this rule. */
  constraintKinds: ConstraintKind[];
  /** Diet/allergy tag values that activate this rule (e.g. 'dairy-free', 'dairy'). */
  dietTags: string[];
  /** Replacement ingredient name. */
  to: string;
  /** Short human-readable note added to the swapped ingredient. */
  note: string;
}

// ─── SUB_RULES ───────────────────────────────────────────────────────────────

export const SUB_RULES: SubRule[] = [
  // ── Specific compound names first (must precede shorter single-word rules) ─
  {
    match: /\b(peanut\s+butter)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['nut-free', 'peanut'],
    to: 'sunflower seed butter',
    note: 'Use sunflower seed butter in equal quantity as a peanut-free alternative',
  },
  {
    match: /\b(almond\s+flour|almond\s+meal)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['nut-free', 'tree-nut', 'almond'],
    to: 'sunflower seed flour',
    note: 'Ground sunflower seeds work as a 1:1 nut-free swap for almond flour',
  },

  // ── Dairy-free / vegan dairy ──────────────────────────────────────────────
  {
    // Negative lookbehinds exclude nut/seed butter compounds (peanut, almond,
    // cashew, sunflower seed, cocoa, shea, apple). "unsalted butter" and plain
    // "butter" still match because none of those words precede "butter".
    match: /(?<!peanut )(?<!almond )(?<!cashew )(?<!sunflower seed )(?<!seed )(?<!nut )(?<!cocoa )(?<!shea )(?<!apple )\bbutter\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['dairy-free', 'dairy', 'vegan'],
    to: 'olive oil',
    note: 'Use same quantity of olive oil as a dairy-free substitute for butter',
  },
  {
    // Negative lookbehinds exclude plant/nut milk compounds (oat, almond, soy,
    // soya, coconut, rice, cashew, hemp, plant, pea). "whole milk", "full-fat
    // milk", and plain "milk" still match.
    match: /(?<!oat )(?<!almond )(?<!soy )(?<!soya )(?<!coconut )(?<!rice )(?<!cashew )(?<!hemp )(?<!plant )(?<!pea )\b(milk|whole\s+milk|full[.-]fat\s+milk)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['dairy-free', 'dairy', 'vegan'],
    to: 'oat milk',
    note: 'Swap for oat milk (or any plant-based milk) in equal quantity',
  },
  {
    match: /\b(heavy\s+cream|double\s+cream|whipping\s+cream)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['dairy-free', 'dairy', 'vegan'],
    to: 'coconut cream',
    note: 'Use full-fat coconut cream — suitable for cooking, not whipping',
  },
  {
    match: /\b(cheese|cheddar|parmesan|mozzarella|feta)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['dairy-free', 'dairy', 'vegan'],
    to: 'dairy-free cheese',
    note: 'Substitute with a dairy-free/vegan cheese alternative',
  },
  {
    match: /\byoghu?rt\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['dairy-free', 'dairy', 'vegan'],
    to: 'coconut yoghurt',
    note: 'Use coconut yoghurt or another plant-based yoghurt',
  },

  // ── Gluten-free ───────────────────────────────────────────────────────────
  {
    match: /\b(wheat\s+flour|all.purpose\s+flour|plain\s+flour|bread\s+flour|wholemeal\s+flour|self.raising\s+flour|strong\s+flour)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['gluten-free', 'celiac', 'coeliac', 'gluten'],
    to: 'gluten-free flour blend',
    note: 'Replace with an equal quantity of a certified gluten-free flour blend',
  },
  {
    match: /\b(breadcrumbs?)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['gluten-free', 'celiac', 'coeliac', 'gluten'],
    to: 'gluten-free breadcrumbs',
    note: 'Use certified gluten-free breadcrumbs',
  },
  {
    match: /\b(soy\s+sauce|regular\s+soy)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['gluten-free', 'celiac', 'coeliac', 'gluten'],
    to: 'tamari',
    note: 'Tamari is a gluten-free soy sauce alternative — use same quantity',
  },

  // ── Egg-free / vegan ──────────────────────────────────────────────────────
  {
    match: /\b(egg|eggs|large\s+egg)\b/i,
    constraintKinds: ['diet', 'allergy'],
    dietTags: ['egg-free', 'vegan', 'egg'],
    to: 'flax egg',
    note: 'Mix 1 tbsp ground flaxseed + 3 tbsp water per egg; rest 5 min to gel',
  },
];

// ─── substitute ──────────────────────────────────────────────────────────────

export interface SubChange {
  from: string;
  to: string;
  note: string;
}

/**
 * Apply substitution rules to an ingredient list based on active constraints.
 * Returns a new ingredient array (non-destructive) + a changes log.
 */
/** True when a "name" reads like a sentence/step rather than an ingredient. */
export function looksLikeProse(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 50 || trimmed.split(/\s+/).filter(Boolean).length >= 7;
}

export function substitute(
  ings: Ingredient[],
  constraints: Constraint[],
): { ingredients: Ingredient[]; changes: SubChange[] } {
  if (constraints.length === 0) return { ingredients: ings.map((i) => ({ ...i })), changes: [] };

  const changes: SubChange[] = [];
  const ingredients = ings.map((ing): Ingredient => {
    // Defense-in-depth: never substitute inside something that looks like prose
    // (a full cooking step that slipped into the ingredient list). Real
    // ingredient names are short; a 7+ word or 50+ char "name" is a sentence,
    // and swapping a word inside it (e.g. "butter") would clobber the whole line.
    if (looksLikeProse(ing.name)) return { ...ing };
    // Find the first rule (specific-first) whose regex matches AND whose
    // constraint is active — single combined check so a later rule can be
    // reached when an earlier rule's regex matches but its constraint isn't.
    const rule = SUB_RULES.find((r) =>
      r.match.test(ing.name) &&
      constraints.some((c) => r.constraintKinds.includes(c.kind) &&
        r.dietTags.some((t) => String(c.value).toLowerCase() === t.toLowerCase())));
    if (!rule) return { ...ing };

    // Skip no-op swaps (e.g. ingredient already named the target value).
    if (rule.to.toLowerCase() === ing.name.toLowerCase()) return { ...ing };

    // Apply substitution, preserving any existing note on the ingredient.
    const note =
      [ing.note, rule.note].filter(Boolean).join('; ') || rule.note;
    changes.push({ from: ing.name, to: rule.to, note: rule.note });
    return { ...ing, name: rule.to, note };
  });

  return { ingredients, changes };
}

// ─── recomputeMacros ─────────────────────────────────────────────────────────

interface MacroEntry {
  pattern: RegExp;
  kcalPer100g: number;
  proteinPer100g: number;
}

/** Minimal reference macro table (kcal + protein per 100g / 100ml). */
const MACRO_TABLE: MacroEntry[] = [
  { pattern: /\bolive\s+oil\b/i,           kcalPer100g: 884, proteinPer100g: 0 },
  { pattern: /\bbutter\b/i,                kcalPer100g: 717, proteinPer100g: 0.9 },
  { pattern: /\b(flour|flour\s+blend)\b/i, kcalPer100g: 364, proteinPer100g: 10 },
  { pattern: /\bsugar\b/i,                 kcalPer100g: 387, proteinPer100g: 0 },
  { pattern: /\b(egg|flax\s+egg)\b/i,      kcalPer100g: 155, proteinPer100g: 13 },
  { pattern: /\b(chicken|beef|pork)\b/i,   kcalPer100g: 200, proteinPer100g: 26 },
  { pattern: /\b(milk|oat\s+milk)\b/i,     kcalPer100g: 50,  proteinPer100g: 3.5 },
  { pattern: /\b(coconut\s+cream)\b/i,     kcalPer100g: 330, proteinPer100g: 3.3 },
];

/**
 * Estimate aggregate kcal and protein from ingredient quantities.
 * Only ingredients with a numeric qty and a weight unit (g/kg/oz/lb) or
 * volume unit (ml/l) that we can proxy are included.
 * Returns undefined values for both if no known ingredient is found.
 */
export function recomputeMacros(
  ings: Ingredient[],
): { kcal?: number; protein?: number } {
  let totalKcal = 0;
  let totalProtein = 0;
  let anyKnown = false;

  for (const ing of ings) {
    if (ing.qty == null) continue;
    const entry = MACRO_TABLE.find((m) => m.pattern.test(ing.name));
    if (!entry) continue;

    // Convert qty to grams for calculation
    let grams: number | null = null;
    switch (ing.unit) {
      case 'g':  grams = ing.qty;          break;
      case 'kg': grams = ing.qty * 1000;   break;
      case 'oz': grams = ing.qty * 28.35;  break;
      case 'lb': grams = ing.qty * 453.59; break;
      case 'ml': grams = ing.qty;          break; // approximate ml ≈ g for liquids
      case 'l':  grams = ing.qty * 1000;   break;
      default:   grams = null;
    }
    if (grams == null) continue;

    totalKcal    += (entry.kcalPer100g    * grams) / 100;
    totalProtein += (entry.proteinPer100g * grams) / 100;
    anyKnown = true;
  }

  if (!anyKnown) return {};
  return { kcal: Math.round(totalKcal), protein: Math.round(totalProtein * 10) / 10 };
}
