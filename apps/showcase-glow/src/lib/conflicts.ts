/**
 * Glow — deterministic routine conflict engine.
 *
 * These are conservative routine GUARDRAILS, not universal medical rules. The
 * wording always suggests a scheduling alternative ("alternate nights", "keep
 * in PM only") rather than alarming the user. Pure + unit-tested so the
 * advice users trust is reproducible.
 */
import { ACTIVE_DEFS, type ActiveCategory, type FlagKind } from './ingredients.ts';

export type Severity = 'hard' | 'caution';

/** A single product as it sits in one routine (AM or PM). */
export interface RoutineItem {
  id: string;
  name: string;
  categories: ActiveCategory[];
  /** Canonical active keys, for detecting the same active stacked twice. */
  actives: string[];
  flags: FlagKind[];
}

export interface Conflict {
  severity: Severity;
  title: string;
  detail: string;
  suggestion: string;
  itemIds: string[];
}

export interface ConflictContext {
  /** True when the profile lists sensitivity or redness as a concern/goal. */
  sensitive?: boolean;
}

function has(item: RoutineItem, cat: ActiveCategory): boolean {
  return item.categories.includes(cat);
}

function itemsWith(items: RoutineItem[], cat: ActiveCategory): RoutineItem[] {
  return items.filter((i) => has(i, cat));
}

const ACTIVE_LABELS = new Map(ACTIVE_DEFS.map((active) => [active.key, active.label]));

function activeLabel(key: string): string {
  return ACTIVE_LABELS.get(key) ?? key.replace(/-/g, ' ');
}

function formatList(values: string[]): string {
  if (values.length <= 1) return values[0] ?? '';
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;
}

/**
 * Check a single routine (already filtered to AM or PM) for conflicts.
 * Returns hard conflicts first, then cautions; deterministic ordering.
 */
export function checkConflicts(items: RoutineItem[], ctx: ConflictContext = {}): Conflict[] {
  const conflicts: Conflict[] = [];

  // 1. Same active stacked across two products → hard.
  const activeToItems = new Map<string, RoutineItem[]>();
  for (const item of items) {
    for (const a of new Set(item.actives)) {
      const list = activeToItems.get(a) ?? [];
      list.push(item);
      activeToItems.set(a, list);
    }
  }
  const sameActivePairs = new Map<string, { items: [RoutineItem, RoutineItem]; activeKeys: string[] }>();
  for (const [activeKey, list] of activeToItems) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const left = list[i]!;
        const right = list[j]!;
        const pairKey = [left.id, right.id].sort().join('\u0000');
        const existing = sameActivePairs.get(pairKey);
        if (existing) {
          existing.activeKeys.push(activeKey);
        } else {
          sameActivePairs.set(pairKey, { items: [left, right], activeKeys: [activeKey] });
        }
      }
    }
  }
  for (const { items: pair, activeKeys } of sameActivePairs.values()) {
    const activeNames = formatList([...new Set(activeKeys)].map(activeLabel));
    conflicts.push({
      severity: 'hard',
      title: 'Same active stacked',
      detail: `${pair[0].name} and ${pair[1].name} share ${activeNames}. Stacking concentrations may cause irritation and barrier disruption.`,
      suggestion: 'Keep one of these, or use them on alternate days.',
      itemIds: pair.map((i) => i.id),
    });
  }

  // 2. Retinoid + exfoliating acid same routine → caution.
  const retinoids = itemsWith(items, 'retinoid');
  const acids = itemsWith(items, 'exfoliating-acid');
  if (retinoids.length && acids.length) {
    conflicts.push({
      severity: 'caution',
      title: 'Retinoid + exfoliating acid',
      detail: 'Using a retinoid and an exfoliating acid in the same routine can over-stress the barrier.',
      suggestion: 'Do not use the same evening — alternate on non-consecutive nights.',
      itemIds: [...retinoids, ...acids].map((i) => i.id),
    });
  }

  // 3. Multiple exfoliating acids same routine → caution.
  if (acids.length >= 2) {
    conflicts.push({
      severity: 'caution',
      title: 'Multiple exfoliating acids',
      detail: 'Layering more than one exfoliating acid at once can over-exfoliate and compromise the barrier.',
      suggestion: 'Use one acid per session, or alternate days.',
      itemIds: acids.map((i) => i.id),
    });
  }

  // 4. Benzoyl peroxide + retinoid → caution.
  const bpo = itemsWith(items, 'benzoyl-peroxide');
  if (bpo.length && retinoids.length) {
    conflicts.push({
      severity: 'caution',
      title: 'Benzoyl peroxide + retinoid',
      detail: 'Benzoyl peroxide can deactivate some retinoids and add dryness when used together.',
      suggestion: 'Alternate nights, unless the product is formulated to combine them.',
      itemIds: [...bpo, ...retinoids].map((i) => i.id),
    });
  }

  // 5. Vitamin C + exfoliating acid → caution (esp. for sensitive skin).
  const vitC = itemsWith(items, 'vitamin-c');
  if (vitC.length && acids.length) {
    conflicts.push({
      severity: 'caution',
      title: 'Vitamin C + exfoliating acid',
      detail: ctx.sensitive
        ? 'Two low-pH actives together can sting and irritate sensitive skin.'
        : 'Vitamin C and acids can reduce each other’s efficacy and may sting together.',
      suggestion: 'Consider Vitamin C in the AM and acids in the PM.',
      itemIds: [...vitC, ...acids].map((i) => i.id),
    });
  }

  // 6. Benzoyl peroxide + vitamin C → caution.
  if (bpo.length && vitC.length) {
    conflicts.push({
      severity: 'caution',
      title: 'Benzoyl peroxide + Vitamin C',
      detail: 'Benzoyl peroxide can oxidise Vitamin C, reducing its benefit.',
      suggestion: 'Separate them across AM and PM.',
      itemIds: [...bpo, ...vitC].map((i) => i.id),
    });
  }

  // 7. Fragrance / essential oils with sensitive skin → caution.
  if (ctx.sensitive) {
    const fragranced = items.filter((i) => i.flags.includes('fragrance') || i.flags.includes('essential-oil'));
    if (fragranced.length) {
      const hasFragrance = fragranced.some((i) => i.flags.includes('fragrance'));
      const hasEssentialOil = fragranced.some((i) => i.flags.includes('essential-oil'));
      const title = hasFragrance && hasEssentialOil
        ? 'Fragrance / essential oils with reactive skin'
        : hasEssentialOil
          ? 'Essential oils with reactive skin'
          : 'Fragrance with reactive skin';
      const detail = hasFragrance && hasEssentialOil
        ? 'Fragrance and essential oils are common triggers for redness and sensitivity.'
        : hasEssentialOil
          ? 'Essential oils are common triggers for redness and sensitivity.'
          : 'Fragrance is a common trigger for redness and sensitivity.';
      conflicts.push({
        severity: 'caution',
        title,
        detail,
        suggestion: 'Patch test, and consider a fragrance-free alternative.',
        itemIds: fragranced.map((i) => i.id),
      });
    }
  }

  // Stable ordering: hard first, then by title.
  return conflicts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'hard' ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

/** Highest severity present, for surfacing the single "top caution". */
export function topConflict(conflicts: Conflict[]): Conflict | null {
  return conflicts[0] ?? null;
}

export function countBySeverity(conflicts: Conflict[]): { hard: number; caution: number } {
  return {
    hard: conflicts.filter((c) => c.severity === 'hard').length,
    caution: conflicts.filter((c) => c.severity === 'caution').length,
  };
}
