import { describe, test, expect } from 'bun:test';
import { buildSetCoachAdvice, type SetCoachInput } from './coach-voice.ts';

function base(over: Partial<SetCoachInput> = {}): SetCoachInput {
  return {
    exercise: { name: 'Back squat', increment: 2.5, unit: 'kg' },
    targetSets: 3,
    targetReps: 5,
    completedSets: [],
    justLoggedSet: null,
    readinessBand: 'ready',
    previousSessionSets: [{ weight: 60, reps: 5 }],
    currentWeight: 60,
    currentReps: 5,
    ...over,
  };
}

describe('buildSetCoachAdvice', () => {
  test('no history → no-history, keeps weight', () => {
    const a = buildSetCoachAdvice(base({ previousSessionSets: [], completedSets: [], justLoggedSet: null }));
    expect(a.reasonCode).toBe('no-history');
    expect(a.nextWeight).toBe(60);
    expect(a.explanation.toLowerCase()).toContain('working weight');
  });

  test('first set with prior history → first-set, keeps weight', () => {
    const a = buildSetCoachAdvice(base({ completedSets: [], justLoggedSet: null }));
    expect(a.reasonCode).toBe('first-set');
    expect(a.nextWeight).toBe(60);
  });

  test('hit all target sets cleanly → advance (+increment), references the set', () => {
    const sets = [{ weight: 60, reps: 5 }, { weight: 60, reps: 5 }, { weight: 60, reps: 5 }];
    const a = buildSetCoachAdvice(base({ completedSets: sets, justLoggedSet: { weight: 60, reps: 5 } }));
    expect(a.reasonCode).toBe('advance');
    expect(a.nextWeight).toBe(62.5);
    expect(a.explanation).toContain('Set 3 was 5 reps');
  });

  test('missed reps → hold, NEVER advance, references the just-logged set', () => {
    const a = buildSetCoachAdvice(base({
      completedSets: [{ weight: 60, reps: 5 }, { weight: 60, reps: 4 }],
      justLoggedSet: { weight: 60, reps: 4 },
    }));
    expect(a.reasonCode).toBe('hold');
    expect(a.reasonCode).not.toBe('advance');
    expect(a.nextWeight).toBe(60);
    expect(a.explanation).toContain('Set 2 was 4 reps against a 5 target');
  });

  test('badly missed reps (≥3 short) → reduce (−increment)', () => {
    const a = buildSetCoachAdvice(base({
      targetReps: 8,
      completedSets: [{ weight: 60, reps: 4 }],
      justLoggedSet: { weight: 60, reps: 4 },
    }));
    expect(a.reasonCode).toBe('reduce');
    expect(a.nextWeight).toBe(57.5);
  });

  test('low readiness after a clean set → hold, keep weight, clean reps', () => {
    const a = buildSetCoachAdvice(base({
      readinessBand: 'caution',
      completedSets: [{ weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 5 },
    }));
    expect(a.reasonCode).toBe('hold');
    expect(a.nextWeight).toBe(60);
    expect(a.explanation.toLowerCase()).toContain('clean');
  });

  test('progression deload wins → deload, uses progression nextWeight', () => {
    const a = buildSetCoachAdvice(base({
      completedSets: [{ weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 5 },
      progression: { action: 'deload', nextWeight: 54, reason: 'Three sessions stalled — back off to rebuild.' },
    }));
    expect(a.reasonCode).toBe('deload');
    expect(a.nextWeight).toBe(54);
  });

  test('progression repeat → repeat', () => {
    const a = buildSetCoachAdvice(base({
      completedSets: [{ weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 5 },
      progression: { action: 'repeat', nextWeight: 60, reason: 'Long layoff — repeat last weight.' },
    }));
    expect(a.reasonCode).toBe('repeat');
  });

  test('mid-session clean but not all sets done → on-track hold', () => {
    const a = buildSetCoachAdvice(base({
      completedSets: [{ weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 5 },
    }));
    expect(a.reasonCode).toBe('hold');
    expect(a.explanation).toContain('to go');
  });

  test('deload via missed reps + progression deload', () => {
    const a = buildSetCoachAdvice(base({
      completedSets: [{ weight: 60, reps: 3 }],
      justLoggedSet: { weight: 60, reps: 3 },
      progression: { action: 'deload', nextWeight: 54, reason: 'stalled' },
    }));
    expect(a.reasonCode).toBe('deload');
  });
});
