/**
 * Glow — deterministic goal matching.
 *
 * For each of the user's goals, decide whether a product helps it, works
 * against it, both (mixed), or is neutral — naming the ingredients responsible.
 * "Helps" comes from each active's `serves`; "against" comes from irritant
 * flags (and the rare ingredient `worksAgainst`). Pure + unit-tested.
 *
 * No dependency on recommendations.ts (which depends on this) — operates on
 * already-detected actives + flags.
 */
import type { DetectedActive, DetectedFlag, FlagKind } from './ingredients.ts';
import { GOAL_LABELS, type GoalKey } from '../db/schema.ts';

export type GoalFitStatus = 'helps' | 'mixed' | 'neutral' | 'against';

export interface GoalFit {
  goal: GoalKey;
  label: string;
  status: GoalFitStatus;
  /** Ingredient labels that help this goal. */
  helpers: string[];
  /** Ingredient/flag labels that work against this goal. */
  against: string[];
}

/** Which goals each irritant flag tends to undermine. */
const FLAG_UNDERMINES: Record<FlagKind, GoalKey[]> = {
  fragrance: ['calm-redness', 'barrier-repair'],
  'essential-oil': ['calm-redness', 'barrier-repair'],
  'drying-alcohol': ['hydration', 'barrier-repair', 'calm-redness'],
  'high-strength-acid': ['calm-redness', 'barrier-repair'],
};

const FLAG_LABEL: Record<FlagKind, string> = {
  fragrance: 'Fragrance',
  'essential-oil': 'Essential oil',
  'drying-alcohol': 'Drying alcohol',
  'high-strength-acid': 'High-strength acid',
};

/**
 * Compute per-goal fit for the user's goals. Always returns one entry per
 * userGoal (so the UI can show the whole strip), in the given order.
 */
export function goalFit(
  actives: DetectedActive[],
  flags: DetectedFlag[],
  userGoals: GoalKey[],
): GoalFit[] {
  return userGoals.map((goal) => {
    const helpers: string[] = [];
    const against: string[] = [];

    for (const a of actives) {
      if (a.serves.includes(goal)) helpers.push(a.label);
      if (a.worksAgainst?.includes(goal)) against.push(a.label);
    }
    for (const f of flags) {
      if (FLAG_UNDERMINES[f.kind].includes(goal)) against.push(FLAG_LABEL[f.kind]);
    }

    const dedupHelp = [...new Set(helpers)];
    const dedupAgainst = [...new Set(against)];
    let status: GoalFitStatus;
    if (dedupHelp.length && dedupAgainst.length) status = 'mixed';
    else if (dedupHelp.length) status = 'helps';
    else if (dedupAgainst.length) status = 'against';
    else status = 'neutral';

    return { goal, label: GOAL_LABELS[goal], status, helpers: dedupHelp, against: dedupAgainst };
  });
}

/** Count goals clearly helped (helps, not mixed) — used for the verdict. */
export function helpedGoalCount(fits: GoalFit[]): number {
  return fits.filter((f) => f.status === 'helps').length;
}

/** Goals actively worked against — used for the verdict + nudges. */
export function againstGoals(fits: GoalFit[]): GoalFit[] {
  return fits.filter((f) => f.status === 'against' || f.status === 'mixed');
}
