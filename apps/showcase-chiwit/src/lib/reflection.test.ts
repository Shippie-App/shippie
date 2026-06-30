import { describe, expect, it } from 'bun:test';
import { buildReflectionInput, weeklyReflection, pickKindQuestion, KIND_QUESTIONS } from './reflection';
import { emptyState } from './store';

const fakeShippie = (result: unknown) => ({ ai: { run: async () => result } }) as never;

describe('weeklyReflection', () => {
  it('falls back to the deterministic letter when consent is off', async () => {
    const state = { ...emptyState(), aiConsent: false };
    const r = await weeklyReflection(fakeShippie({ output: 'AI TEXT', source: 'edge' }), state, '2026-06-20');
    expect(r.source).toBe('local');
    expect(r.text).not.toBe('AI TEXT'); // never calls AI without consent
  });

  it('falls back to the deterministic letter when AI is unavailable even with consent', async () => {
    const state = { ...emptyState(), aiConsent: true };
    const r = await weeklyReflection(fakeShippie({ output: null, source: 'unavailable' }), state, '2026-06-20');
    expect(r.source).toBe('local');
  });

  it('uses AI text when consent is on and AI is available', async () => {
    const state = { ...emptyState(), aiConsent: true };
    const r = await weeklyReflection(fakeShippie({ output: 'a gentle week', source: 'edge', state: 'ready' }), state, '2026-06-20');
    expect(r.source).toBe('ai');
    expect(r.text).toBe('a gentle week');
  });

  it('carries no raw journal text off-device by default', () => {
    const input = buildReflectionInput(emptyState(), '2026-06-20');
    expect(JSON.stringify(input)).not.toContain('journal');
  });
});

describe('pickKindQuestion', () => {
  it('returns a stable question for a given day', () => {
    const q1 = pickKindQuestion(emptyState(), new Date('2026-06-25T09:00:00'));
    const q2 = pickKindQuestion(emptyState(), new Date('2026-06-25T21:00:00'));
    expect(q1).toBe(q2);
    expect(KIND_QUESTIONS).toContain(q1);
  });
});
