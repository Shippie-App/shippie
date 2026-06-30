// palate. — buildCookSteps pure helper tests
import { describe, expect, it } from 'bun:test';
import { buildCookSteps, stepTimerSeconds } from './Glance.tsx';
import type { CookStep } from './Glance.tsx';
import type { RecipeVersion } from '../lib/types.ts';
import type { Step } from '../lib/recipe-types.ts';

// ── minimal factories ─────────────────────────────────────────────────────────

function makeStep(id: string, text: string, sortOrder = 0, timerSeconds?: number): Step {
  return { id, text, sortOrder, timerSeconds };
}

function makeVersion(steps: Step[]): RecipeVersion {
  return {
    id: 'v1',
    recipeId: 'r1',
    label: 'Original',
    constraints: [],
    rationale: 'Original',
    diff: { ingredientsAdded: [], ingredientsRemoved: [], ingredientsChanged: [], stepsChanged: [] },
    ingredients: [],
    steps,
    servings: 2,
    source: 'manual',
    createdAt: 0,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('buildCookSteps', () => {
  it('returns one CookStep per version step', () => {
    const version = makeVersion([
      makeStep('s1', 'Boil water for 10 minutes', 0),
      makeStep('s2', 'Add pasta', 1),
    ]);
    const steps = buildCookSteps(version);
    expect(steps).toHaveLength(2);
  });

  it('sorts steps by sortOrder (ascending)', () => {
    const version = makeVersion([
      makeStep('s2', 'Second step', 2),
      makeStep('s1', 'First step', 0),
      makeStep('s3', 'Third step', 5),
    ]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.id).toBe('s1');
    expect(steps[1]!.id).toBe('s2');
    expect(steps[2]!.id).toBe('s3');
  });

  it('uses the first word of the text as the word label', () => {
    const version = makeVersion([makeStep('s1', 'Mix everything together', 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.word).toBe('Mix');
  });

  it('sets line to the full step text', () => {
    const text = 'Preheat oven to 200°C for 20 minutes.';
    const version = makeVersion([makeStep('s1', text, 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.line).toBe(text);
  });

  it('detects heat mode for oven/bake keywords', () => {
    const version = makeVersion([makeStep('s1', 'Bake in the oven at 180°C', 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.mode).toBe('heat');
  });

  it('detects hands-on mode for mix/stir keywords', () => {
    const version = makeVersion([makeStep('s1', 'Mix the butter and sugar', 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.mode).toBe('hands on');
  });

  it('defaults to rest mode for non-matching text', () => {
    const version = makeVersion([makeStep('s1', 'Leave to cool for 30 minutes', 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.mode).toBe('rest');
  });

  it('sets timerSeconds when the step has a timer', () => {
    const version = makeVersion([makeStep('s1', 'Simmer gently', 0, 600)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.timerSeconds).toBe(600);
  });

  it('sets timeLabel to formatted string when timerSeconds is set', () => {
    const version = makeVersion([makeStep('s1', 'Simmer gently', 0, 1200)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.timeLabel).toBe('20 min');
  });

  it('timeLabel uses seconds for sub-minute timers', () => {
    const version = makeVersion([makeStep('s1', 'Quick stir', 0, 30)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.timeLabel).toBe('30 s');
  });

  it('timeLabel uses hours for timers >= 3600s', () => {
    const version = makeVersion([makeStep('s1', 'Proof the dough', 0, 7200)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.timeLabel).toBe('2 h');
  });

  it('timerSeconds is undefined when not set', () => {
    const version = makeVersion([makeStep('s1', 'Chop the onions', 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.timerSeconds).toBeUndefined();
    expect(steps[0]!.timeLabel).toBeUndefined();
  });

  it('returns empty array for a version with no steps', () => {
    const version = makeVersion([]);
    expect(buildCookSteps(version)).toHaveLength(0);
  });

  it('preserves step id in CookStep', () => {
    const version = makeVersion([makeStep('my-step-id', 'Fold the dough gently', 0)]);
    const steps = buildCookSteps(version);
    expect(steps[0]!.id).toBe('my-step-id');
  });

  it('does not mutate the original version steps array', () => {
    const originalSteps = [makeStep('s2', 'Second', 2), makeStep('s1', 'First', 0)];
    const version = makeVersion([...originalSteps]);
    buildCookSteps(version);
    // sortOrder of original should be unchanged
    expect(version.steps[0]!.sortOrder).toBe(2);
    expect(version.steps[1]!.sortOrder).toBe(0);
  });
});

// ── stepTimerSeconds ───────────────────────────────────────────────────────────

describe('stepTimerSeconds', () => {
  it('returns timerSeconds for a step with a timer', () => {
    const step: CookStep = {
      id: 's1',
      word: 'Simmer',
      line: 'Simmer gently for 20 minutes',
      mode: 'heat',
      timerSeconds: 1200,
      timeLabel: '20 min',
    };
    expect(stepTimerSeconds(step)).toBe(1200);
  });

  it('returns null for a step without timerSeconds', () => {
    const step: CookStep = {
      id: 's1',
      word: 'Chop',
      line: 'Chop the onions',
      mode: 'hands on',
    };
    expect(stepTimerSeconds(step)).toBeNull();
  });
});
