/**
 * Tests for the A2 optional AI rephrase layer.
 *
 * Focus areas:
 *  1. buildAiPrompt — pure, deterministic; includes the right signals;
 *     never embeds forbidden health tokens.
 *  2. requestAiCoachLine — handles all failure paths without throwing.
 */
import { describe, expect, it } from 'bun:test';
import {
  type AiCoachContext,
  type AiSdk,
  buildAiPrompt,
  requestAiCoachLine,
} from './ai-coach.ts';

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------

const fullCtx: AiCoachContext = {
  readinessBand: 'ready',
  loadBand: 'optimal',
  lastScheme: { sets: 5, reps: 5, weight: 100, unit: 'kg' },
  targetReps: 5,
  progressionAction: 'increase',
  exerciseName: 'Back Squat',
};

const nullCtx: AiCoachContext = {
  readinessBand: null,
  loadBand: null,
  lastScheme: null,
  targetReps: null,
  progressionAction: null,
  exerciseName: 'Deadlift',
};

// ---------------------------------------------------------------------------
// buildAiPrompt — pure function contract
// ---------------------------------------------------------------------------

describe('buildAiPrompt', () => {
  it('includes the exercise name', () => {
    const prompt = buildAiPrompt(fullCtx);
    expect(prompt).toContain('Back Squat');
  });

  it('includes the readiness band word', () => {
    const prompt = buildAiPrompt(fullCtx);
    expect(prompt).toContain('ready');
  });

  it('includes the load band word', () => {
    const prompt = buildAiPrompt(fullCtx);
    expect(prompt).toContain('optimal');
  });

  it('includes the last scheme weight and reps', () => {
    const prompt = buildAiPrompt(fullCtx);
    expect(prompt).toContain('100');
    expect(prompt).toContain('kg');
    expect(prompt).toContain('5 reps');
  });

  it('includes the progression action word', () => {
    const prompt = buildAiPrompt(fullCtx);
    expect(prompt).toContain('increase');
  });

  it('is deterministic — same input produces identical output', () => {
    expect(buildAiPrompt(fullCtx)).toBe(buildAiPrompt(fullCtx));
  });

  it('does not throw with all-null optional fields', () => {
    expect(() => buildAiPrompt(nullCtx)).not.toThrow();
    const prompt = buildAiPrompt(nullCtx);
    expect(prompt).toContain('Deadlift');
  });

  // Privacy invariant — forbidden tokens must never appear in the prompt
  const FORBIDDEN = [
    'sleep',
    'cycle',
    'nutrition',
    'caffeine',
    'medical',
    'diagnos',
  ] as const;

  for (const token of FORBIDDEN) {
    it(`does NOT contain forbidden token: "${token}"`, () => {
      const prompt = buildAiPrompt(fullCtx).toLowerCase();
      expect(prompt).not.toContain(token);
    });
  }

  it('does NOT embed forbidden tokens even when null ctx is used', () => {
    const prompt = buildAiPrompt(nullCtx).toLowerCase();
    for (const token of FORBIDDEN) {
      expect(prompt).not.toContain(token);
    }
  });
});

// ---------------------------------------------------------------------------
// requestAiCoachLine — graceful failure contract
// ---------------------------------------------------------------------------

describe('requestAiCoachLine', () => {
  it('returns null when source is "unavailable"', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({ source: 'unavailable', output: null }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('returns the output string when source is "edge" and output is a non-empty string', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({
          source: 'edge',
          output: 'Push for a single across the top set.',
        }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBe('Push for a single across the top set.');
  });

  it('returns the output string when source is "local"', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({
          source: 'local',
          output: 'Drive through your heels on this set.',
        }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBe('Drive through your heels on this set.');
  });

  it('returns null when sdk.ai.run throws', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => {
          throw new Error('network error');
        },
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('returns null when output is an empty string', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({ source: 'edge', output: '' }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('returns null when output is a whitespace-only string', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({ source: 'edge', output: '   ' }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('returns null when output is a non-string (number)', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({ source: 'edge', output: 42 }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('returns null when output is a non-string (object)', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({ source: 'edge', output: { text: 'hi' } }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('returns null when output is null with a non-unavailable source', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({ source: 'local', output: null }),
      },
    };
    const result = await requestAiCoachLine(sdk, fullCtx);
    expect(result).toBeNull();
  });

  it('never throws — sdk sync throw path', async () => {
    const sdk = {
      ai: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        run: (): any => { throw new Error('sync throw'); },
      },
    } as AiSdk;
    await expect(requestAiCoachLine(sdk, fullCtx)).resolves.toBeNull();
  });

  it('works correctly with all-null optional context fields', async () => {
    const sdk: AiSdk = {
      ai: {
        run: async () => ({
          source: 'edge',
          output: 'Solid session today.',
        }),
      },
    };
    const result = await requestAiCoachLine(sdk, nullCtx);
    expect(result).toBe('Solid session today.');
  });
});
