/**
 * Glow — bridge stored routine steps into the conflict engine, and derive the
 * AM/PM "today" view. Pure helpers, no DB.
 */
import { ACTIVE_DEFS, detectActives, parseIngredients, type ActiveCategory } from './ingredients.ts';
import type { RoutineItem } from './conflicts.ts';
import { stepActives } from '../db/queries.ts';
import type { RoutineStep, TimeOfDay } from '../db/schema.ts';

const KEY_TO_CATEGORY = new Map<string, ActiveCategory>(ACTIVE_DEFS.map((d) => [d.key, d.category]));

/** Categories implied by a set of canonical active keys. */
export function categoriesForActives(keys: string[]): ActiveCategory[] {
  const cats = new Set<ActiveCategory>();
  for (const k of keys) {
    const c = KEY_TO_CATEGORY.get(k);
    if (c) cats.add(c);
  }
  return [...cats];
}

/**
 * Map a stored routine step to a conflict-engine RoutineItem. Actives come
 * from the linked product's parsed ingredients when available; for a hand-typed
 * step with no product link we best-effort detect actives from the step name
 * (e.g. "Retinol Serum", "BHA Exfoliant", "Vitamin C") so typed routines still
 * get conflict-checked. Only known terms match, so false positives are avoided.
 */
export function routineItem(step: RoutineStep): RoutineItem {
  const stored = stepActives(step);
  const fromName = stored.length === 0 ? detectActives(parseIngredients(step.name)).map((a) => a.key) : [];
  const actives = [...new Set([...stored, ...fromName])];
  return {
    id: step.id,
    name: step.name,
    categories: categoriesForActives(actives),
    actives,
    flags: [],
  };
}

/** Steps that apply to a given time of day (includes "both"). */
export function stepsForTime(steps: RoutineStep[], tod: TimeOfDay): RoutineStep[] {
  return steps
    .filter((s) => s.time_of_day === tod || s.time_of_day === 'both')
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}
