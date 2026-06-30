/**
 * Glow — deterministic product verdict + routine-fit engine.
 *
 * Given a parsed product (actives + flags) and the user's profile + current
 * routine, produce a conservative Good / Caution / Avoid verdict with plain
 * reasons. Wording stays non-medical ("may", "consider", "watch"). Pure +
 * unit-tested.
 */
import {
  activeCategories,
  detectActives,
  detectFlags,
  hasStrongExfoliant,
  parseIngredients,
  type ActiveCategory,
  type DetectedActive,
  type DetectedFlag,
  type FlagKind,
} from './ingredients.ts';
import { checkConflicts, type Conflict, type RoutineItem } from './conflicts.ts';
import { goalFit, helpedGoalCount, type GoalFit } from './goal-fit.ts';
import { matchAvoid, targetFromActives, type AvoidMatch } from './avoid.ts';
import type { AvoidItem, GoalKey } from '../db/schema.ts';

export type Verdict = 'good' | 'caution' | 'avoid';

export interface ScanProfile {
  /** Concern/goal keys that imply reactive skin (sensitivity, redness, barrier). */
  sensitive: boolean;
  /** Raw concern keys, e.g. ['sensitivity','redness']. */
  concerns: string[];
  /** The user's chosen goals, for positive goal-fit. */
  goals: GoalKey[];
  /** The user's personal avoid-list. */
  avoid?: AvoidItem[];
}

export interface ParsedProduct {
  ingredients: string[];
  actives: DetectedActive[];
  flags: DetectedFlag[];
  categories: ActiveCategory[];
  strongExfoliant: boolean;
}

export interface VerdictResult {
  verdict: Verdict;
  reasons: string[];
  /** Conflicts this product would introduce against the current routine. */
  routineConflicts: Conflict[];
  actives: DetectedActive[];
  flags: DetectedFlag[];
  /** Per-goal fit for the user's goals. */
  goalFits: GoalFit[];
  /** Avoid-list items this product trips. */
  avoidMatches: AvoidMatch[];
}

const SENSITIVE_CONCERNS = ['sensitivity', 'redness', 'barrier'];

export function isSensitiveProfile(concerns: string[]): boolean {
  return concerns.some((c) => SENSITIVE_CONCERNS.includes(c));
}

/** Parse a raw ingredient string into the structured product shape. */
export function parseProduct(rawText: string): ParsedProduct {
  const rawTokens = rawText.split(/[,\n;]+/).map((t) => t.trim()).filter(Boolean);
  const ingredients = parseIngredients(rawText);
  return {
    ingredients,
    actives: detectActives(ingredients),
    flags: detectFlags(rawTokens),
    categories: activeCategories(ingredients),
    strongExfoliant: hasStrongExfoliant(ingredients),
  };
}

/**
 * Score a parsed product for this user, considering their current routine.
 *
 * Severity ladder (conservative):
 *   - avoid:   a flag the user is specifically reactive to (fragrance /
 *              essential oil / drying alcohol) AND a sensitivity-type concern.
 *   - caution: introduces any routine conflict, OR carries a flag with no
 *              matching concern, OR is a strong exfoliant for sensitive skin.
 *   - good:    no issues for this user.
 */
export function scoreProduct(
  product: ParsedProduct,
  profile: ScanProfile,
  currentRoutine: RoutineItem[] = [],
): VerdictResult {
  const reasons: string[] = [];

  // Build the hypothetical routine = current + this product, and diff.
  const candidate: RoutineItem = {
    id: '__candidate__',
    name: 'This product',
    categories: product.categories,
    actives: product.actives.map((a) => a.key),
    flags: product.flags.map((f) => f.kind),
  };
  const all = checkConflicts([...currentRoutine, candidate], { sensitive: profile.sensitive });
  const routineConflicts = all.filter((c) => c.itemIds.includes('__candidate__'));

  const reactiveFlags: FlagKind[] = ['fragrance', 'essential-oil', 'drying-alcohol'];
  const hasReactiveFlag = product.flags.some((f) => reactiveFlags.includes(f.kind));

  let verdict: Verdict = 'good';

  if (hasReactiveFlag && profile.sensitive) {
    verdict = 'avoid';
    for (const f of product.flags) {
      if (reactiveFlags.includes(f.kind)) {
        reasons.push(`Contains ${f.label.toLowerCase()} — a common trigger for your reactive skin.`);
      }
    }
  }

  if (verdict !== 'avoid') {
    if (routineConflicts.length) {
      verdict = 'caution';
      for (const c of routineConflicts) {
        reasons.push(`${c.title}: ${c.suggestion}`);
      }
    }
    if (product.strongExfoliant && profile.sensitive) {
      verdict = 'caution';
      reasons.push('Strong exfoliant — introduce slowly and watch for irritation on sensitive skin.');
    }
    if (hasReactiveFlag && !profile.sensitive) {
      verdict = verdict === 'good' ? 'caution' : verdict;
      const f = product.flags.find((x) => reactiveFlags.includes(x.kind));
      if (f) reasons.push(`Contains ${f.label.toLowerCase()} — fine for many, but patch test if you react.`);
    }
  }

  // Avoid-list: a hit pulls the verdict down to at least Caution (Avoid for
  // sensitive skin), and is surfaced plainly. Warns, never blocks.
  const avoidMatches = matchAvoid(
    targetFromActives(product.actives, product.ingredients),
    profile.avoid ?? [],
  );
  if (avoidMatches.length) {
    verdict = profile.sensitive ? 'avoid' : verdict === 'avoid' ? 'avoid' : 'caution';
    for (const m of avoidMatches) {
      reasons.push(`Contains ${m.trigger} — on your avoid-list.`);
    }
  }

  const goalFits = goalFit(product.actives, product.flags, profile.goals);
  const helped = helpedGoalCount(goalFits);

  if (verdict === 'good') {
    const helpedNames = goalFits.filter((f) => f.status === 'helps').map((f) => f.label);
    if (helped >= 2) {
      reasons.push(`Strong fit — supports your ${helpedNames.join(' and ')} goals, with no conflicts.`);
    } else if (helped === 1) {
      reasons.push(`Supports your ${helpedNames[0]} goal, with no conflicts for you.`);
    } else if (product.actives.length) {
      reasons.push(`Brings ${product.actives.map((a) => a.label).join(', ')} with no routine conflicts for you.`);
    } else {
      reasons.push('No flagged actives or conflicts for your profile.');
    }
  }

  return { verdict, reasons, routineConflicts, actives: product.actives, flags: product.flags, goalFits, avoidMatches };
}

/** One-line, non-medical headline for a verdict. */
export function verdictHeadline(v: Verdict): string {
  switch (v) {
    case 'good':
      return 'Good fit for your skin';
    case 'caution':
      return 'Caution — review before adding';
    case 'avoid':
      return 'Worth avoiding for now';
  }
}
