/**
 * Glow — optional AI surfaces, all with deterministic fallback.
 *
 * Mirrors the summariseWithFallback pattern (read-later / palate):
 *   1. Try shippie.ai.run({ task, input }) via the container.
 *   2. If source === 'unavailable', output is unparseable, or it throws,
 *      fall back to the deterministic engine — which NEVER fails.
 *
 * PRIVACY INVARIANTS (load-bearing):
 *   - AI is opt-in; callers must check prefs.aiConsent first.
 *   - Progress PHOTOS are NEVER sent to edge/generative AI. Only a label photo
 *     the user actively scans goes to the vision task.
 *   - Raw private notes are NEVER sent. Letter polish receives ONLY aggregate
 *     scores + observation bullets (PII-light derived signals).
 *   - Every call catches errors and returns a deterministic result so the core
 *     loop never blocks on AI and no broken widget is ever rendered.
 */
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import { weeklyLetter } from './progress.ts';
import type { Checkin } from '../db/schema.ts';

export type AiSource = 'ai' | 'deterministic' | 'unavailable';

// ── Vision: extract product + ingredients from a label photo ─────────────────
export interface VisionExtract {
  productName?: string;
  brand?: string;
  ingredientsText?: string;
  /** 'ai' when the vision model returned usable text; 'unavailable' otherwise. */
  source: AiSource;
}

/**
 * Run label OCR/vision on a user-captured label photo. Returns
 * { source: 'unavailable' } when the runtime has no vision model — callers
 * then fall back to manual paste. Never throws.
 */
export async function visionExtractLabel(
  shippie: Pick<ShippieIframeSdk, 'ai'>,
  file: File | Blob,
): Promise<VisionExtract> {
  try {
    const result = await shippie.ai.run({ task: 'vision', input: file });
    if (result.source === 'unavailable') return { source: 'unavailable' };
    const parsed = parseVisionOutput(result.output);
    if (!parsed) return { source: 'unavailable' };
    return { ...parsed, source: 'ai' };
  } catch {
    return { source: 'unavailable' };
  }
}

/**
 * Tolerant parse of the vision task output. Accepts either a structured object
 * ({ productName, brand, ingredients }) or a flat list of label text lines /
 * detected labels, from which we recover an ingredients blob.
 */
export function parseVisionOutput(output: unknown): Omit<VisionExtract, 'source'> | null {
  if (output == null) return null;

  if (typeof output === 'object' && !Array.isArray(output)) {
    const o = output as Record<string, unknown>;
    const ingredientsText = typeof o.ingredients === 'string'
      ? o.ingredients
      : Array.isArray(o.ingredients)
        ? (o.ingredients as unknown[]).filter((x) => typeof x === 'string').join(', ')
        : typeof o.text === 'string'
          ? o.text
          : undefined;
    const productName = typeof o.productName === 'string' ? o.productName : typeof o.name === 'string' ? o.name : undefined;
    const brand = typeof o.brand === 'string' ? o.brand : undefined;
    if (!ingredientsText && !productName) return null;
    return { productName, brand, ingredientsText };
  }

  if (Array.isArray(output)) {
    const labels = output
      .map((l) => {
        if (typeof l === 'string') return l;
        if (l && typeof l === 'object' && typeof (l as { label?: unknown }).label === 'string') {
          return (l as { label: string }).label;
        }
        return null;
      })
      .filter((x): x is string => !!x);
    if (labels.length === 0) return null;
    return { ingredientsText: labels.join(', ') };
  }

  if (typeof output === 'string' && output.trim()) {
    return { ingredientsText: output.trim() };
  }
  return null;
}

// ── Weekly letter polish (aggregate-only) ────────────────────────────────────
export interface LetterResult {
  text: string;
  source: AiSource;
}

/**
 * Optionally polish the deterministic weekly letter. The prompt contains ONLY
 * the aggregate observation bullets — never the raw note field or any photo.
 * Falls back to the deterministic letter on any failure.
 */
export async function polishWeeklyLetter(
  shippie: Pick<ShippieIframeSdk, 'ai'>,
  checkins: Checkin[],
  aggregateObservations: string[],
): Promise<LetterResult> {
  const deterministic = weeklyLetter(checkins);
  if (aggregateObservations.length === 0) {
    return { text: deterministic, source: 'deterministic' };
  }
  try {
    const prompt = buildLetterPrompt(aggregateObservations);
    const result = await shippie.ai.run({ task: 'summarise', input: prompt });
    if (result.source === 'unavailable') return { text: deterministic, source: 'deterministic' };
    const text = typeof result.output === 'string' ? result.output.trim() : '';
    if (!text || text.length < 20) return { text: deterministic, source: 'deterministic' };
    return { text, source: 'ai' };
  } catch {
    return { text: deterministic, source: 'deterministic' };
  }
}

export function buildLetterPrompt(observations: string[]): string {
  return [
    'You are a calm, encouraging skincare journal assistant. Write a short, warm',
    'weekly "skin letter" (2–4 sentences) from the aggregate observations below.',
    'Rules: no diagnosis, no treatment claims, no medical authority. Use soft',
    'language ("may", "consider", "watch"). End by reminding them to ask a',
    'dermatologist if something feels off. Do not invent numbers beyond those given.',
    '',
    'Observations:',
    ...observations.map((o) => `- ${o}`),
    '',
    'Respond with the letter text only.',
  ].join('\n');
}

// ── Routine assistant (PII-light) ────────────────────────────────────────────
export interface RoutineAssistInput {
  goals: string[];
  /** Product display names + categories + actives only — never notes. */
  products: Array<{ name: string; category?: string; actives: string[] }>;
}

export interface RoutineAssistResult {
  text: string;
  source: AiSource;
}

/**
 * Optional routine assistant. Sends only goals + product names/categories/
 * actives. Returns { source: 'unavailable' } if the runtime has no model;
 * never throws. The deterministic conflict engine remains the source of truth.
 */
export async function routineAssist(
  shippie: Pick<ShippieIframeSdk, 'ai'>,
  input: RoutineAssistInput,
): Promise<RoutineAssistResult> {
  try {
    const prompt = buildRoutinePrompt(input);
    const result = await shippie.ai.run({ task: 'generate', input: prompt });
    if (result.source === 'unavailable') return { text: '', source: 'unavailable' };
    const text = typeof result.output === 'string' ? result.output.trim() : '';
    if (!text) return { text: '', source: 'unavailable' };
    return { text, source: 'ai' };
  } catch {
    return { text: '', source: 'unavailable' };
  }
}

export function buildRoutinePrompt(input: RoutineAssistInput): string {
  const products = input.products
    .map((p) => `- ${p.name}${p.category ? ` (${p.category})` : ''}${p.actives.length ? ` — actives: ${p.actives.join(', ')}` : ''}`)
    .join('\n');
  return [
    'You are a careful, non-medical skincare routine assistant. Suggest a sensible',
    'AM/PM order and any scheduling tips for the products below, given the goals.',
    'Rules: conservative guardrails only, never diagnosis or treatment claims, use',
    'soft language, and recommend asking a dermatologist for anything clinical.',
    '',
    `Goals: ${input.goals.join(', ') || 'general skin health'}`,
    'Products:',
    products || '- (none yet)',
    '',
    'Respond with a short, friendly plan.',
  ].join('\n');
}
