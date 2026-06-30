import { describe, test, expect } from 'bun:test';
import { emptyState, type ChiwitState } from './store';
import {
  GUIDES,
  guideById,
  PERSONAS,
  personaById,
  setCoachPersona,
  addIntent,
  removeIntent,
  intentsOf,
  activeGuides,
  hasPath,
  pickStepText,
  ensureDailySteps,
  todaysStep,
  resolveStep,
  rerollStep,
  intentProgress,
  pathSummary,
  composeGuidance,
  buildCoachContext,
  dailyGuidance,
  selectCoachAction,
} from './coach';

function withMood(state: ChiwitState, date: string, mood: string): ChiwitState {
  return {
    ...state,
    days: { ...state.days, [date]: { date, mood: mood as never, things: {}, journal: [] } },
  };
}

describe('guides', () => {
  test('three guides with distinct accents', () => {
    expect(GUIDES.map((g) => g.id)).toEqual(['life', 'craft', 'spirit']);
    const accents = new Set(GUIDES.map((g) => g.accentVar));
    expect(accents.size).toBe(3);
  });
  test('guideById falls back to first guide', () => {
    expect(guideById('life').id).toBe('life');
    expect(guideById('nope' as never).id).toBe('life');
  });
  test('every guide has aspirations and steps', () => {
    for (const g of GUIDES) {
      expect(g.aspirations.length).toBeGreaterThan(0);
      expect(g.steps.length).toBeGreaterThan(1); // reroll needs ≥2
    }
  });
});

describe('coach persona', () => {
  test('three personas with distinct ids', () => {
    expect(PERSONAS.map((p) => p.id)).toEqual(['gentle', 'direct', 'reflective']);
    expect(personaById('direct').name).toBe('direct');
    expect(personaById('nope' as never).id).toBe('gentle');
  });
  test('setCoachPersona stores the choice', () => {
    expect(setCoachPersona(emptyState(), 'reflective').coachPersona).toBe('reflective');
  });
  test('composeGuidance changes voice by persona', () => {
    const s = emptyState();
    const gentle = composeGuidance(s, '2026-06-26', 'gentle');
    const direct = composeGuidance(s, '2026-06-26', 'direct');
    const reflective = composeGuidance(s, '2026-06-26', 'reflective');
    expect(gentle).not.toBe(direct);
    expect(direct).not.toBe(reflective);
    // reflective onboarding asks a question
    expect(reflective).toMatch(/\?/);
  });
  test('composeGuidance defaults to stored persona', () => {
    const s = setCoachPersona(emptyState(), 'direct');
    expect(composeGuidance(s, '2026-06-26')).toBe(composeGuidance(s, '2026-06-26', 'direct'));
  });
});

describe('intents', () => {
  test('addIntent appends a trimmed aspiration', () => {
    const s = addIntent(emptyState(), 'craft', '  finish what i start  ');
    expect(intentsOf(s)).toHaveLength(1);
    expect(intentsOf(s)[0]!.aspiration).toBe('finish what i start');
    expect(intentsOf(s)[0]!.guide).toBe('craft');
  });
  test('addIntent ignores empty aspiration', () => {
    expect(intentsOf(addIntent(emptyState(), 'life', '   '))).toHaveLength(0);
  });
  test('hasPath / activeGuides reflect intents', () => {
    let s = emptyState();
    expect(hasPath(s)).toBe(false);
    s = addIntent(s, 'spirit', 'feel grounded');
    s = addIntent(s, 'life', 'rest without guilt');
    expect(hasPath(s)).toBe(true);
    expect(activeGuides(s)).toEqual(['life', 'spirit']); // GUIDES order, deduped
  });
  test('removeIntent removes the intent and its steps', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    const id = intentsOf(s)[0]!.id;
    s = ensureDailySteps(s, '2026-06-26');
    expect(s.coachSteps).toHaveLength(1);
    s = removeIntent(s, id);
    expect(intentsOf(s)).toHaveLength(0);
    expect(s.coachSteps).toHaveLength(0);
  });
});

describe('daily steps', () => {
  const DAY = '2026-06-26';
  test('pickStepText is deterministic and from the bank', () => {
    const a = pickStepText('craft', 'intent-1', DAY);
    const b = pickStepText('craft', 'intent-1', DAY);
    expect(a).toBe(b);
    expect(guideById('craft').steps).toContain(a);
  });
  test('ensureDailySteps creates one open step per intent, idempotently', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    s = addIntent(s, 'craft', 'focus');
    s = ensureDailySteps(s, DAY);
    expect(s.coachSteps).toHaveLength(2);
    expect(s.coachSteps!.every((st) => st.status === 'open' && st.date === DAY)).toBe(true);
    const again = ensureDailySteps(s, DAY);
    expect(again.coachSteps).toHaveLength(2); // no duplicates
    expect(again).toBe(s); // unchanged reference when nothing to add
  });
  test('ensureDailySteps does not resurrect or overwrite a resolved step', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    const id = intentsOf(s)[0]!.id;
    s = ensureDailySteps(s, DAY);
    const stepId = todaysStep(s, id, DAY)!.id;
    s = resolveStep(s, stepId, 'done');
    s = ensureDailySteps(s, DAY);
    expect(s.coachSteps).toHaveLength(1);
    expect(todaysStep(s, id, DAY)!.status).toBe('done');
  });
});

describe('resolve + reroll', () => {
  const DAY = '2026-06-26';
  function seed() {
    let s = addIntent(emptyState(), 'craft', 'focus');
    s = ensureDailySteps(s, DAY);
    const id = todaysStep(s, intentsOf(s)[0]!.id, DAY)!.id;
    return { s, id };
  }
  test('resolveStep marks done with a timestamp, and toggles back to open', () => {
    let { s, id } = seed();
    s = resolveStep(s, id, 'done', 123);
    let step = s.coachSteps!.find((x) => x.id === id)!;
    expect(step.status).toBe('done');
    expect(step.resolvedAt).toBe(123);
    s = resolveStep(s, id, 'done');
    step = s.coachSteps!.find((x) => x.id === id)!;
    expect(step.status).toBe('open');
    expect(step.resolvedAt).toBeUndefined();
  });
  test('rerollStep swaps to a different step from the bank and reopens it', () => {
    let { s, id } = seed();
    const before = s.coachSteps!.find((x) => x.id === id)!.text;
    s = resolveStep(s, id, 'done');
    s = rerollStep(s, id, DAY);
    const step = s.coachSteps!.find((x) => x.id === id)!;
    expect(step.text).not.toBe(before);
    expect(guideById('craft').steps).toContain(step.text);
    expect(step.status).toBe('open');
  });
});

describe('progress', () => {
  test('intentProgress counts done days and a consecutive streak', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    const id = intentsOf(s)[0]!.id;
    // three consecutive days ending today, all done
    for (const d of ['2026-06-24', '2026-06-25', '2026-06-26']) {
      s = ensureDailySteps(s, d);
      s = resolveStep(s, todaysStep(s, id, d)!.id, 'done');
    }
    const p = intentProgress(s, id, '2026-06-26');
    expect(p.done).toBe(3);
    expect(p.daysWalked).toBe(3);
    expect(p.streak).toBe(3);
    expect(p.lastDoneDate).toBe('2026-06-26');
  });
  test('streak counts yesterday when today not yet done', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    const id = intentsOf(s)[0]!.id;
    s = ensureDailySteps(s, '2026-06-25');
    s = resolveStep(s, todaysStep(s, id, '2026-06-25')!.id, 'done');
    const p = intentProgress(s, id, '2026-06-26');
    expect(p.streak).toBe(1);
  });
  test('pathSummary aggregates today and all-time', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    s = addIntent(s, 'craft', 'focus');
    s = ensureDailySteps(s, '2026-06-26');
    const lifeStep = s.coachSteps!.find((x) => x.guide === 'life')!;
    s = resolveStep(s, lifeStep.id, 'done');
    const sum = pathSummary(s, '2026-06-26');
    expect(sum.intents).toBe(2);
    expect(sum.guides).toBe(2);
    expect(sum.stepsDoneToday).toBe(1);
    expect(sum.openToday).toBe(1);
  });
});

describe('guidance', () => {
  test('composeGuidance prompts onboarding with no path', () => {
    expect(composeGuidance(emptyState(), '2026-06-26')).toMatch(/where you want to grow/);
  });
  test('composeGuidance softens on a heavy day', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    s = ensureDailySteps(s, '2026-06-26');
    s = withMood(s, '2026-06-26', 'heavy');
    expect(composeGuidance(s, '2026-06-26')).toMatch(/heavy|lightest|small step/);
  });
  test('composeGuidance acknowledges all steps done', () => {
    let s = addIntent(emptyState(), 'life', 'rest');
    s = ensureDailySteps(s, '2026-06-26');
    s = resolveStep(s, todaysStep(s, intentsOf(s)[0]!.id, '2026-06-26')!.id, 'done');
    expect(composeGuidance(s, '2026-06-26')).toMatch(/done|showed up/);
  });
  test('buildCoachContext carries aspirations + counts, never raw journal', () => {
    let s = addIntent(emptyState(), 'craft', 'focus on what matters');
    s = ensureDailySteps(s, '2026-06-26');
    const ctx = buildCoachContext(s, '2026-06-26');
    expect(ctx.guides[0]!.aspiration).toBe('focus on what matters');
    expect(ctx.openToday).toBe(1);
    expect(JSON.stringify(ctx)).not.toMatch(/journal/);
  });
});

describe('dailyGuidance AI gating', () => {
  const DAY = '2026-06-26';
  function pathState() {
    return ensureDailySteps(addIntent(emptyState(), 'life', 'rest'), DAY);
  }
  test('returns local guidance when consent is off', async () => {
    const shippie = { ai: { run: async () => ({ output: 'AI LINE', source: 'local' as const }) } };
    const r = await dailyGuidance(shippie, pathState(), DAY);
    expect(r.source).toBe('local');
  });
  test('uses AI when consented and available', async () => {
    const s = { ...pathState(), aiConsent: true };
    const shippie = { ai: { run: async () => ({ output: '  keep going, gently.  ', source: 'local' as const }) } };
    const r = await dailyGuidance(shippie, s, DAY);
    expect(r).toEqual({ text: 'keep going, gently.', source: 'ai' });
  });
  test('falls back to local when AI is unavailable', async () => {
    const s = { ...pathState(), aiConsent: true };
    const shippie = { ai: { run: async () => ({ output: null, source: 'unavailable' as const }) } };
    const r = await dailyGuidance(shippie, s, DAY);
    expect(r.source).toBe('local');
  });
  test('falls back to local when AI throws', async () => {
    const s = { ...pathState(), aiConsent: true };
    const shippie = { ai: { run: async () => { throw new Error('boom'); } } };
    const r = await dailyGuidance(shippie, s, DAY);
    expect(r.source).toBe('local');
    expect(r.text).toBe(composeGuidance(s, DAY));
  });
});

// ── selectCoachAction — the one next action after a mood is logged ─────────
describe('selectCoachAction', () => {
  const DATE = '2026-06-29';

  test('with a focus → exactly one path step, no invite', () => {
    let state = addIntent(emptyState(), 'life', 'rest without guilt');
    state = withMood(state, DATE, 'okay');
    const action = selectCoachAction(state, DATE);
    expect(action.kind).toBe('one-small-step');
    expect(action.intentId).toBe(intentsOf(state)[0]!.id);
    expect(action.inviteFocus).toBe(false);
  });

  test('focus action targets the FIRST intent', () => {
    let state = addIntent(emptyState(), 'life', 'first');
    state = addIntent(state, 'craft', 'second');
    state = withMood(state, DATE, 'light');
    const action = selectCoachAction(state, DATE);
    expect(action.intentId).toBe(intentsOf(state)[0]!.id);
  });

  test('no focus, neutral mood → just-note-it + a quiet invite', () => {
    const state = withMood(emptyState(), DATE, 'okay');
    const action = selectCoachAction(state, DATE);
    expect(action.kind).toBe('just-note-it');
    expect(action.inviteFocus).toBe(true);
    expect(action.intentId).toBeUndefined();
  });

  test('no focus, heavy/low mood → talk-it-through + a quiet invite', () => {
    for (const mood of ['heavy', 'low']) {
      const state = withMood(emptyState(), DATE, mood);
      const action = selectCoachAction(state, DATE);
      expect(action.kind).toBe('talk-it-through');
      expect(action.inviteFocus).toBe(true);
    }
  });

  test('always returns a single action kind (never multiple competing steps)', () => {
    const valid = ['one-small-step', 'talk-it-through', 'just-note-it'];
    const noFocus = selectCoachAction(withMood(emptyState(), DATE, 'bright'), DATE);
    const withFocus = selectCoachAction(
      withMood(addIntent(emptyState(), 'spirit', 'be grounded'), DATE, 'bright'),
      DATE,
    );
    expect(valid).toContain(noFocus.kind);
    expect(valid).toContain(withFocus.kind);
    // invite only ever appears without a focus
    expect(noFocus.inviteFocus).toBe(true);
    expect(withFocus.inviteFocus).toBe(false);
  });
});
