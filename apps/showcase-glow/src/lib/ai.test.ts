import { describe, expect, it } from 'bun:test';
import {
  buildLetterPrompt,
  parseVisionOutput,
  polishWeeklyLetter,
  routineAssist,
  visionExtractLabel,
} from './ai.ts';
import { weeklyLetter } from './progress.ts';
import type { Checkin } from '../db/schema.ts';

// Minimal fake of the bits of the SDK we use.
function fakeAi(impl: (args: { task: string; input: unknown }) => unknown) {
  return { ai: { run: async (args: { task: string; input: unknown }) => impl(args) } } as never;
}
const throwingAi = { ai: { run: async () => { throw new Error('boom'); } } } as never;
const unavailableAi = fakeAi(() => ({ source: 'unavailable', output: null }));

const checkins: Checkin[] = [
  { id: 'c1', date: '2026-01-01', week: 1, redness: 3, texture: 3, hydration: 3, breakouts: 3, sensitivity: 3 },
  { id: 'c2', date: '2026-01-08', week: 2, redness: 3, texture: 3, hydration: 5, breakouts: 3, sensitivity: 3 },
];

describe('parseVisionOutput', () => {
  it('reads a structured object', () => {
    const out = parseVisionOutput({ productName: 'CE Ferulic', brand: 'SkinCeuticals', ingredients: ['Water', 'Ascorbic Acid'] });
    expect(out!.productName).toBe('CE Ferulic');
    expect(out!.ingredientsText).toContain('Ascorbic Acid');
  });
  it('reads a flat label array', () => {
    const out = parseVisionOutput([{ label: 'Niacinamide' }, { label: 'Zinc' }]);
    expect(out!.ingredientsText).toBe('Niacinamide, Zinc');
  });
  it('reads a raw string', () => {
    expect(parseVisionOutput('Water, Glycerin')!.ingredientsText).toBe('Water, Glycerin');
  });
  it('returns null for empty/garbage', () => {
    expect(parseVisionOutput(null)).toBeNull();
    expect(parseVisionOutput([])).toBeNull();
    expect(parseVisionOutput({})).toBeNull();
  });
});

describe('visionExtractLabel', () => {
  const file = new Blob(['x'], { type: 'image/jpeg' });
  it('returns unavailable when the model is unavailable', async () => {
    const r = await visionExtractLabel(unavailableAi, file);
    expect(r.source).toBe('unavailable');
  });
  it('returns unavailable (never throws) when the call throws', async () => {
    const r = await visionExtractLabel(throwingAi, file);
    expect(r.source).toBe('unavailable');
  });
  it('returns parsed text on success', async () => {
    const ai = fakeAi(() => ({ source: 'edge', output: 'Water, Retinol' }));
    const r = await visionExtractLabel(ai, file);
    expect(r.source).toBe('ai');
    expect(r.ingredientsText).toBe('Water, Retinol');
  });
});

describe('polishWeeklyLetter', () => {
  const obs = ['Hydration improved +20 pts.', 'Overall comfort is up (68/100 this week).'];
  it('falls back to the deterministic letter when unavailable', async () => {
    const r = await polishWeeklyLetter(unavailableAi, checkins, obs);
    expect(r.source).toBe('deterministic');
    expect(r.text).toBe(weeklyLetter(checkins));
  });
  it('falls back when the call throws', async () => {
    const r = await polishWeeklyLetter(throwingAi, checkins, obs);
    expect(r.source).toBe('deterministic');
  });
  it('falls back when AI output is too short', async () => {
    const ai = fakeAi(() => ({ source: 'edge', output: 'ok' }));
    const r = await polishWeeklyLetter(ai, checkins, obs);
    expect(r.source).toBe('deterministic');
  });
  it('uses the AI text when valid', async () => {
    const polished = 'A calm, warm letter about your skin this week that is plenty long enough.';
    const ai = fakeAi(() => ({ source: 'edge', output: polished }));
    const r = await polishWeeklyLetter(ai, checkins, obs);
    expect(r.source).toBe('ai');
    expect(r.text).toBe(polished);
  });
  it('does not call AI when there are no observations', async () => {
    let called = false;
    const ai = fakeAi(() => { called = true; return { source: 'edge', output: 'x'.repeat(50) }; });
    const r = await polishWeeklyLetter(ai, [], []);
    expect(called).toBe(false);
    expect(r.source).toBe('deterministic');
  });
});

describe('buildLetterPrompt', () => {
  it('includes the observations and the non-medical guardrail', () => {
    const prompt = buildLetterPrompt(['Hydration improved +20 pts.']);
    expect(prompt).toContain('Hydration improved +20 pts.');
    expect(prompt.toLowerCase()).toContain('dermatologist');
    expect(prompt.toLowerCase()).toContain('no diagnosis');
  });
});

describe('routineAssist', () => {
  it('returns unavailable gracefully on throw', async () => {
    const r = await routineAssist(throwingAi, { goals: ['hydration'], products: [] });
    expect(r.source).toBe('unavailable');
    expect(r.text).toBe('');
  });
  it('returns AI text on success', async () => {
    const ai = fakeAi(() => ({ source: 'edge', output: 'AM: cleanse, vitamin C, SPF.' }));
    const r = await routineAssist(ai, { goals: ['even-tone'], products: [{ name: 'Vit C', actives: ['ascorbic-acid'] }] });
    expect(r.source).toBe('ai');
    expect(r.text).toContain('AM');
  });
});
