/**
 * A2 — optional AI rephrase layer for the coach read feature.
 *
 * Shapes abstract, privacy-safe training signals into a natural-language
 * prompt and calls the Shippie iframe-sdk AI surface (`sdk.ai.run`).
 * Returns null whenever the AI surface is unavailable, returns empty
 * output, or throws — the caller falls back to the deterministic A1 note
 * (buildCoachNote) in all of those cases.
 *
 * PRIVACY INVARIANT: No raw health metrics (sleep, cycle, nutrition,
 * caffeine, bodyweight, HRV numbers, etc.) are included in the prompt.
 * Only abstract band words derived from those signals are passed.
 *
 * Framing: strength-coaching assistance, never medical advice.
 */

/** Abstract, privacy-safe training context passed to the AI layer. */
export interface AiCoachContext {
  /**
   * Readiness band WORD only — e.g. 'ready'|'hold'|'caution'|'unknown'.
   * Derived on-device from cross-app intent signals; raw values never
   * cross this boundary.
   */
  readinessBand: string | null;
  /**
   * ACWR load band WORD only — e.g. 'optimal'|'high'|'low'|'unknown'.
   * Derived from the training-load utility; raw ratios never cross this
   * boundary.
   */
  loadBand: string | null;
  /** Most recent logged scheme for this exercise. */
  lastScheme: { sets: number; reps: number; weight: number; unit: string } | null;
  /** Rep target for today's top set. */
  targetReps: number | null;
  /**
   * Progression action word — e.g. 'increase'|'hold'|'deload'|'test'.
   * Derived from the progression utility; the raw algorithm output.
   */
  progressionAction: string | null;
  /** Exercise name — safe to include in the prompt. */
  exerciseName: string;
  /** User-selected coach tone. */
  coachingStyle?: 'direct' | 'encouraging' | 'technical' | string | null;
  /** Long-term, user-authored training memory summary. */
  longTermMemory?: string | null;
}

/**
 * Build the natural-language prompt for the AI coaching call.
 *
 * Pure and deterministic — no side effects, no network, no randomness.
 * Always frames the output as strength-coaching assistance; never medical.
 * Must NOT embed any raw health metric — only the abstract band words
 * and exercise data passed in via `ctx`.
 */
export function buildAiPrompt(ctx: AiCoachContext): string {
  const parts: string[] = [
    `You are a strength coach giving a brief, practical cue to a lifter.`,
    `Exercise: ${ctx.exerciseName}.`,
  ];

  if (ctx.lastScheme) {
    const { sets, reps, weight, unit } = ctx.lastScheme;
    parts.push(
      `Last session: ${sets} sets × ${reps} reps @ ${weight} ${unit}.`,
    );
  }

  if (ctx.targetReps !== null) {
    parts.push(`Today's target: ${ctx.targetReps} reps on the top set.`);
  }

  if (ctx.progressionAction) {
    parts.push(`Progression recommendation: ${ctx.progressionAction}.`);
  }

  if (ctx.longTermMemory) {
    parts.push(`Long-term coach memory: ${ctx.longTermMemory}.`);
  }

  if (ctx.coachingStyle) {
    parts.push(`Coach tone: ${ctx.coachingStyle}.`);
  }

  if (ctx.readinessBand) {
    parts.push(`Readiness signal: ${ctx.readinessBand}.`);
  }

  if (ctx.loadBand) {
    parts.push(`Training load: ${ctx.loadBand}.`);
  }

  parts.push(
    `Give one concise training cue (1–2 sentences) for this set.`,
    `Frame it as practical training assistance only — not clinical or health advice.`,
    `Be direct, positive, and specific without fake hype. Do not mention AI, algorithms, or data sources.`,
  );

  return parts.join(' ');
}

/**
 * Minimal shape of the SDK surface this module needs.
 * Passed as a parameter so the function is fully mockable in tests.
 */
export interface AiSdk {
  ai: {
    run(req: {
      task: 'generate';
      input: unknown;
      options?: Record<string, unknown>;
    }): Promise<{ output: unknown; source: string }>;
  };
}

/**
 * Call the Shippie iframe-sdk AI surface to get a natural-language
 * coaching cue for the given context.
 *
 * Returns the AI-generated string on success, or null in every failure
 * scenario:
 *   - `source === 'unavailable'` (no env.AI binding, common in dev)
 *   - output is empty, non-string, or whitespace-only
 *   - the sdk call throws for any reason
 *
 * Never throws. The caller should fall back to the deterministic A1
 * coach note whenever this returns null.
 *
 * @param sdk  - The iframe-sdk instance (or any compatible mock). Pass
 *               the `shippie` singleton from `src/lib/intent-bus.ts`.
 * @param ctx  - Abstract training signals for this session/exercise.
 */
export async function requestAiCoachLine(
  sdk: AiSdk,
  ctx: AiCoachContext,
): Promise<string | null> {
  try {
    const prompt = buildAiPrompt(ctx);
    const result = await sdk.ai.run({
      task: 'generate',
      input: { prompt },
    });

    // The primary guard: unavailable means env.AI isn't bound.
    if (result.source === 'unavailable') {
      return null;
    }

    const output = result.output;

    // Guard: output must be a non-empty string.
    if (typeof output !== 'string' || output.trim() === '') {
      return null;
    }

    return output;
  } catch {
    // Never propagate — always fall back gracefully.
    return null;
  }
}
