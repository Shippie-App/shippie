/**
 * Glow — personal avoid-list matching.
 *
 * Given what a product/step contains and the user's avoid-list, find matches.
 * Three kinds: a specific ingredient (by key or name), a whole family, or a
 * free-typed term. Pure + unit-tested. Warns, never blocks — the UI decides
 * how to surface it.
 */
import type { DetectedActive } from './ingredients.ts';
import { findIngredient } from './library.ts';
import type { AvoidItem } from '../db/schema.ts';

export interface AvoidTarget {
  activeKeys: string[];
  families: string[];
  /** Normalized ingredient name tokens. */
  ingredientNames: string[];
}

export interface AvoidMatch {
  item: AvoidItem;
  /** Human-readable thing that triggered the match. */
  trigger: string;
}

/** Build a target from detected actives + the full ingredient name list. */
export function targetFromActives(actives: DetectedActive[], ingredientNames: string[]): AvoidTarget {
  return {
    activeKeys: actives.map((a) => a.key),
    families: [...new Set(actives.map((a) => a.family))],
    ingredientNames: ingredientNames.map((n) => n.toLowerCase()),
  };
}

/** Build a target from canonical active keys (e.g. a routine step) + names. */
export function targetFromKeys(activeKeys: string[], names: string[]): AvoidTarget {
  const families = [...new Set(activeKeys.map((k) => findIngredient(k)?.family).filter(Boolean) as string[])];
  return {
    activeKeys,
    families,
    ingredientNames: names.map((n) => n.toLowerCase()),
  };
}

/** Return the avoid-list items this target trips, with what triggered each. */
export function matchAvoid(target: AvoidTarget, avoid: AvoidItem[]): AvoidMatch[] {
  const matches: AvoidMatch[] = [];
  for (const item of avoid) {
    if (item.kind === 'ingredient') {
      if (target.activeKeys.includes(item.value)) {
        matches.push({ item, trigger: item.label });
        continue;
      }
      const v = item.value.toLowerCase();
      if (target.ingredientNames.some((n) => n.includes(v))) {
        matches.push({ item, trigger: item.label });
      }
    } else if (item.kind === 'family') {
      if (target.families.includes(item.value)) matches.push({ item, trigger: item.label });
    } else {
      const v = item.value.trim().toLowerCase();
      if (v && target.ingredientNames.some((n) => n.includes(v))) {
        matches.push({ item, trigger: item.value });
      }
    }
  }
  return matches;
}

/** Keys for highlighting "on your avoid-list" in the library (`kind:value`). */
export function avoidKeySet(avoid: AvoidItem[]): Set<string> {
  return new Set(avoid.filter((a) => a.kind !== 'custom').map((a) => `${a.kind}:${a.value}`));
}

/** Add or remove an avoid item (toggle by kind+value). Returns the new list. */
export function toggleAvoid(avoid: AvoidItem[], item: AvoidItem): AvoidItem[] {
  const exists = avoid.some((a) => a.kind === item.kind && a.value === item.value);
  if (exists) return avoid.filter((a) => !(a.kind === item.kind && a.value === item.value));
  return [...avoid, item];
}
