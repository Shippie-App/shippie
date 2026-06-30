import { describe, expect, it } from 'bun:test';
import { profileToConstraints } from './Profile.tsx';
import type { TasteProfile, Constraint } from '../lib/recipe-types.ts';

// ─── Minimal profile factory ──────────────────────────────────────────────────

function makeProfile(overrides?: Partial<TasteProfile>): TasteProfile {
  return {
    diet: [],
    allergies: [],
    dislikes: [],
    cuisinesLoved: [],
    equipment: [],
    skill: 'home',
    defaultServings: 4,
    ...overrides,
  };
}

// ─── profileToConstraints ─────────────────────────────────────────────────────

describe('profileToConstraints', () => {
  it('returns empty array for an empty profile', () => {
    const result = profileToConstraints(makeProfile());
    // skill is 'home' which is always present, but no diet/allergies
    const dietAndAllergy = result.filter(
      (c) => c.kind === 'diet' || c.kind === 'allergy',
    );
    expect(dietAndAllergy).toHaveLength(0);
  });

  it('maps each diet entry to a diet constraint', () => {
    const profile = makeProfile({ diet: ['dairy-free', 'gluten-free'] });
    const result = profileToConstraints(profile);
    const diets = result.filter((c) => c.kind === 'diet');
    expect(diets).toHaveLength(2);
    expect(diets.map((c) => c.value)).toContain('dairy-free');
    expect(diets.map((c) => c.value)).toContain('gluten-free');
  });

  it('maps each allergy entry to an allergy constraint', () => {
    const profile = makeProfile({ allergies: ['egg', 'nuts'] });
    const result = profileToConstraints(profile);
    const allergies = result.filter((c) => c.kind === 'allergy');
    expect(allergies).toHaveLength(2);
    expect(allergies.map((c) => c.value)).toContain('egg');
    expect(allergies.map((c) => c.value)).toContain('nuts');
  });

  it('includes skill constraint', () => {
    const profile = makeProfile({ skill: 'beginner' });
    const result = profileToConstraints(profile);
    const skillConstraint = result.find((c) => c.kind === 'skill');
    expect(skillConstraint).toBeDefined();
    expect(skillConstraint!.value).toBe('beginner');
  });

  it('includes budget constraint when set', () => {
    const profile = makeProfile({ budget: 'thrifty' });
    const result = profileToConstraints(profile);
    const budgetConstraint = result.find((c) => c.kind === 'budget');
    expect(budgetConstraint).toBeDefined();
    expect(budgetConstraint!.value).toBe('thrifty');
  });

  it('omits budget constraint when not set', () => {
    const profile = makeProfile({ budget: undefined });
    const result = profileToConstraints(profile);
    const budgetConstraint = result.find((c) => c.kind === 'budget');
    expect(budgetConstraint).toBeUndefined();
  });

  it('does NOT include defaultServings as a servings constraint', () => {
    // defaultServings is excluded to avoid conflicting with Remix screen's servings input
    const profile = makeProfile({ defaultServings: 6 });
    const result = profileToConstraints(profile);
    const servings = result.find((c) => c.kind === 'servings');
    expect(servings).toBeUndefined();
  });

  it('returns constraints in order: diet, allergy, skill, budget', () => {
    const profile = makeProfile({
      diet: ['vegan'],
      allergies: ['nuts'],
      skill: 'confident',
      budget: 'standard',
    });
    const result = profileToConstraints(profile);
    const kinds = result.map((c: Constraint) => c.kind);
    expect(kinds.indexOf('diet')).toBeLessThan(kinds.indexOf('allergy'));
    expect(kinds.indexOf('allergy')).toBeLessThan(kinds.indexOf('skill'));
    expect(kinds.indexOf('skill')).toBeLessThan(kinds.indexOf('budget'));
  });

  it('handles a fully-populated profile without errors', () => {
    const profile: TasteProfile = {
      diet: ['dairy-free', 'gluten-free'],
      allergies: ['egg', 'shellfish'],
      dislikes: ['coriander'],
      cuisinesLoved: ['Italian', 'Japanese'],
      equipment: ['stand mixer', 'wok'],
      skill: 'confident',
      defaultServings: 2,
      macros: { kcal: 2000, protein: 80 },
      budget: 'splurge',
    };
    const result = profileToConstraints(profile);
    expect(Array.isArray(result)).toBe(true);
    // Verify counts
    expect(result.filter((c) => c.kind === 'diet')).toHaveLength(2);
    expect(result.filter((c) => c.kind === 'allergy')).toHaveLength(2);
  });
});
