import { describe, expect, it } from 'bun:test';
import { goalFit, helpedGoalCount, againstGoals } from './goal-fit.ts';
import { detectActives, detectFlags, parseIngredients } from './ingredients.ts';
import type { GoalKey } from '../db/schema.ts';

function fitFor(raw: string, goals: GoalKey[]) {
  const ings = parseIngredients(raw);
  const rawTokens = raw.split(/[,\n;]+/).map((t) => t.trim());
  return goalFit(detectActives(ings), detectFlags(rawTokens), goals);
}

describe('goalFit', () => {
  it('marks a goal "helps" when an active serves it', () => {
    const fits = fitFor('Aqua, Ceramide NP, Niacinamide', ['barrier-repair', 'hydration']);
    const barrier = fits.find((f) => f.goal === 'barrier-repair')!;
    expect(barrier.status).toBe('helps');
    expect(barrier.helpers).toContain('Ceramides');
  });

  it('marks a goal "against" when only an irritant flag undermines it', () => {
    const fits = fitFor('Aqua, Glycerin, Parfum', ['calm-redness']);
    const calm = fits.find((f) => f.goal === 'calm-redness')!;
    expect(calm.status).toBe('against');
    expect(calm.against).toContain('Fragrance');
  });

  it('marks a goal "mixed" when something helps AND something undermines', () => {
    // Niacinamide helps calm-redness; fragrance undermines it.
    const fits = fitFor('Aqua, Niacinamide, Fragrance', ['calm-redness']);
    const calm = fits.find((f) => f.goal === 'calm-redness')!;
    expect(calm.status).toBe('mixed');
    expect(calm.helpers).toContain('Niacinamide');
    expect(calm.against).toContain('Fragrance');
  });

  it('marks a goal "neutral" when nothing touches it', () => {
    const fits = fitFor('Aqua, Glycerin', ['anti-ageing']);
    expect(fits[0]!.status).toBe('neutral');
  });

  it('returns one entry per user goal, in order', () => {
    const goals: GoalKey[] = ['hydration', 'even-tone', 'acne-control'];
    const fits = fitFor('Aqua, Hyaluronic Acid', goals);
    expect(fits.map((f) => f.goal)).toEqual(goals);
  });

  it('dedupes helpers/against', () => {
    const fits = fitFor('Parfum, Fragrance, Glycerin', ['barrier-repair']);
    const b = fits.find((f) => f.goal === 'barrier-repair')!;
    expect(b.against.filter((x) => x === 'Fragrance').length).toBe(1);
  });
});

describe('helpedGoalCount / againstGoals', () => {
  it('counts cleanly helped goals and lists against/mixed', () => {
    const fits = fitFor('Ceramide NP, Hyaluronic Acid, Fragrance', ['barrier-repair', 'hydration', 'calm-redness']);
    // barrier: ceramide helps but fragrance undermines → mixed; hydration: HA helps (no undermine) → helps; calm-redness: fragrance only → against
    expect(helpedGoalCount(fits)).toBe(1); // hydration
    expect(againstGoals(fits).length).toBe(2); // barrier(mixed) + calm-redness(against)
  });
});
