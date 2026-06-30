import { describe, test, expect } from 'bun:test';
import {
  assembleSetCoachInput,
  nextSetSeed,
  summariseSetHistory,
  summariseSessionProgress,
} from './session-coach.ts';
import { buildSetCoachAdvice } from './coach-voice.ts';

describe('assembleSetCoachInput', () => {
  test('appends the just-logged set to prior sets and keys current* to it', () => {
    const input = assembleSetCoachInput({
      exerciseName: 'Back squat',
      increment: 2.5,
      unit: 'kg',
      targetSets: 3,
      targetReps: 5,
      priorSets: [{ weight: 60, reps: 5 }, { weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 5 },
      readinessBand: 'ready',
      previousSessionSets: [{ weight: 57.5, reps: 5 }],
    });
    expect(input.completedSets).toHaveLength(3);
    expect(input.completedSets[2]).toEqual({ weight: 60, reps: 5 });
    expect(input.currentWeight).toBe(60);
    expect(input.currentReps).toBe(5);
    expect(input.exercise).toEqual({ name: 'Back squat', increment: 2.5, unit: 'kg' });
    expect(input.previousSessionSets).toEqual([{ weight: 57.5, reps: 5 }]);
  });

  test('null progression normalises to undefined', () => {
    const input = assembleSetCoachInput({
      exerciseName: 'Bench', increment: 2.5, unit: 'kg', targetSets: 3, targetReps: 5,
      priorSets: [], justLoggedSet: { weight: 40, reps: 5 }, progression: null,
      readinessBand: 'ready', previousSessionSets: [],
    });
    expect(input.progression).toBeUndefined();
  });

  test('feeds buildSetCoachAdvice so a clean final set advances + references the set', () => {
    const input = assembleSetCoachInput({
      exerciseName: 'Back squat', increment: 2.5, unit: 'kg', targetSets: 3, targetReps: 5,
      priorSets: [{ weight: 60, reps: 5 }, { weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 5 },
      readinessBand: 'ready', previousSessionSets: [],
    });
    const advice = buildSetCoachAdvice(input);
    expect(advice.reasonCode).toBe('advance');
    expect(advice.nextWeight).toBe(62.5);
    expect(advice.explanation).toContain('Set 3 was 5 reps');
  });

  test('a missed just-logged set never advances through the assembler', () => {
    const input = assembleSetCoachInput({
      exerciseName: 'Back squat', increment: 2.5, unit: 'kg', targetSets: 3, targetReps: 5,
      priorSets: [{ weight: 60, reps: 5 }],
      justLoggedSet: { weight: 60, reps: 3 },
      readinessBand: 'ready', previousSessionSets: [],
    });
    const advice = buildSetCoachAdvice(input);
    expect(advice.reasonCode).not.toBe('advance');
    expect(advice.explanation).toContain('Set 2 was 3 reps');
  });
});

describe('nextSetSeed', () => {
  const current = { weight: 60, reps: 5 };
  test('uses advice next* when positive', () => {
    const seed = nextSetSeed(
      { headline: '', explanation: '', nextWeight: 62.5, nextReps: 5, confidence: 'high', reasonCode: 'advance' },
      current,
    );
    expect(seed).toEqual({ weight: 62.5, reps: 5 });
  });

  test('falls back to current when advice weight is zero', () => {
    const seed = nextSetSeed(
      { headline: '', explanation: '', nextWeight: 0, nextReps: 0, confidence: 'low', reasonCode: 'no-history' },
      current,
    );
    expect(seed).toEqual({ weight: 60, reps: 5 });
  });

  test('reduce advice drops the weight for the next set', () => {
    const seed = nextSetSeed(
      { headline: '', explanation: '', nextWeight: 57.5, nextReps: 8, confidence: 'medium', reasonCode: 'reduce' },
      current,
    );
    expect(seed).toEqual({ weight: 57.5, reps: 8 });
  });
});

describe('summariseSetHistory', () => {
  test('lists logged sets then pads pending up to target', () => {
    const entries = summariseSetHistory({
      sets: [{ weight: 60, reps: 8 }, { weight: 60, reps: 6 }],
      targetSets: 3,
      unit: 'kg',
    });
    expect(entries).toEqual([
      { label: 'Set 1', detail: '60kg × 8', done: true },
      { label: 'Set 2', detail: '60kg × 6', done: true },
      { label: 'Set 3', detail: 'pending', done: false },
    ]);
  });

  test('no padding when target is zero (open session)', () => {
    const entries = summariseSetHistory({ sets: [{ weight: 40, reps: 10 }], targetSets: 0, unit: 'lb' });
    expect(entries).toEqual([{ label: 'Set 1', detail: '40lb × 10', done: true }]);
  });

  test('trims fractional weights', () => {
    const entries = summariseSetHistory({ sets: [{ weight: 62.5, reps: 5 }], targetSets: 1, unit: 'kg' });
    expect(entries[0]?.detail).toBe('62.5kg × 5');
  });

  test('all-pending before any set is logged', () => {
    const entries = summariseSetHistory({ sets: [], targetSets: 2, unit: 'kg' });
    expect(entries.every((e) => !e.done)).toBe(true);
    expect(entries).toHaveLength(2);
  });
});

describe('summariseSessionProgress', () => {
  test('formats move + set + total counts', () => {
    expect(summariseSessionProgress({
      exerciseIndex: 1, exerciseCount: 5, setsDoneThisExercise: 2, targetSetsThisExercise: 3, totalSetsLogged: 7,
    })).toBe('Move 2 of 5 · 2/3 sets · 7 logged this session');
  });

  test('open exercise (no target) pluralises sets', () => {
    expect(summariseSessionProgress({
      exerciseIndex: 0, exerciseCount: 1, setsDoneThisExercise: 1, targetSetsThisExercise: 0, totalSetsLogged: 1,
    })).toBe('Move 1 of 1 · 1 set · 1 logged this session');
  });

  test('exercise index is clamped to the count', () => {
    expect(summariseSessionProgress({
      exerciseIndex: 9, exerciseCount: 3, setsDoneThisExercise: 0, targetSetsThisExercise: 3, totalSetsLogged: 0,
    })).toContain('Move 3 of 3');
  });
});
