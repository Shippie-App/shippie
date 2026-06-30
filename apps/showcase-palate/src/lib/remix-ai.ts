// palate. — AI chef remix (edge generate + deterministic fallback)
//
// Mirrors the summariseWithFallback pattern from
// apps/showcase-read-later/src/lib/summarise.ts:
//   1. Try shippie.ai.run({ task: 'generate', ... }) via the container.
//   2. If source === 'unavailable', output is unparseable, or the call throws,
//      fall back to applyConstraints (deterministic, offline, never fails).
//
// PRIVACY: CookNote bodies are NEVER included in the prompt. Only
// recipe title/ingredients/steps + constraints + opt-in profile fields.

import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import type { Recipe, Constraint, TasteProfile, Ingredient, Step, Mood } from './recipe-types.ts';
import { applyConstraints } from './remix-engine.ts';
import { newId } from './id.ts';

export interface RemixAiResult {
  ingredients: Ingredient[];
  steps: Step[];
  rationale: string;
  source: 'ai' | 'deterministic';
}

// ─── Mood directive ───────────────────────────────────────────────────────────

/**
 * Map a Mood value to a human-readable prompt directive for the AI chef.
 * Pure — suitable for unit tests.
 */
export function moodToDirective(mood: Mood): string {
  switch (mood) {
    case 'comfort': return 'hearty and comforting';
    case 'light': return 'lighter and healthier';
    case 'quick': return 'ready in ≤30 min, fewer steps';
    case 'fancy': return 'elevate with restaurant technique and presentation';
    case 'use-what-i-have': return 'use only common pantry staples';
  }
}

// ─── Prompt builder ───────────────────────────────────────────────────────────

/**
 * Build a "helpful chef" prompt for the edge generate task.
 * Includes: recipe title/servings/ingredients/steps + constraints + opt-in profile fields.
 * NEVER includes: CookNote bodies, photos, or any other user private data.
 */
export function buildRemixPrompt(
  recipe: Recipe,
  constraints: Constraint[],
  profileFields?: Partial<TasteProfile>,
  chefInstruction?: string,
): string {
  const lines: string[] = [
    'You are a helpful, encouraging culinary chef assistant. Your job is to thoughtfully remix recipes.',
    'Remix the recipe below to satisfy the given constraints. Keep the spirit of the dish.',
    'Return ONLY a valid JSON object with this exact shape (no extra text):',
    '{ "ingredients": [{ "name": "...", "qty": <number|null>, "unit": "<string|null>", "note": "<string|null>" }], "steps": [{ "text": "..." }], "rationale": "..." }',
    '',
    `Recipe: ${recipe.title}`,
    `Servings: ${recipe.servings}`,
    '',
    'Ingredients:',
  ];

  for (const ing of recipe.ingredients) {
    const parts: string[] = [];
    if (ing.qty != null) parts.push(String(ing.qty));
    if (ing.unit) parts.push(ing.unit);
    parts.push(ing.name);
    if (ing.note) parts.push(`(${ing.note})`);
    lines.push(`- ${parts.join(' ')}`);
  }

  lines.push('', 'Steps:');
  for (let i = 0; i < recipe.steps.length; i++) {
    lines.push(`${i + 1}. ${recipe.steps[i]!.text}`);
  }

  // Mood constraint — rendered once as a directive, NOT in the generic loop
  const moodConstraint = constraints.find((c) => c.kind === 'mood');
  if (moodConstraint) {
    lines.push('', `Mood: ${moodToDirective(moodConstraint.value as Mood)}`);
  }

  const nonMoodConstraints = constraints.filter((c) => c.kind !== 'mood');
  if (nonMoodConstraints.length > 0) {
    lines.push('', 'Constraints to apply:');
    for (const c of nonMoodConstraints) {
      lines.push(`- ${c.kind}: ${c.value}`);
    }
  }

  if (profileFields) {
    const profileLines: string[] = [];
    if (profileFields.diet && profileFields.diet.length > 0) {
      profileLines.push(`Diet preferences: ${profileFields.diet.join(', ')}`);
    }
    if (profileFields.allergies && profileFields.allergies.length > 0) {
      profileLines.push(`Allergies: ${profileFields.allergies.join(', ')}`);
    }
    if (profileFields.skill) {
      profileLines.push(`Skill level: ${profileFields.skill}`);
    }
    if (profileFields.cuisinesLoved && profileFields.cuisinesLoved.length > 0) {
      profileLines.push(`Cuisines they love: ${profileFields.cuisinesLoved.join(', ')}`);
    }
    if (profileFields.budget) {
      profileLines.push(`Budget: ${profileFields.budget}`);
    }
    if (profileLines.length > 0) {
      lines.push('', 'Chef notes about this person:');
      lines.push(...profileLines);
    }
  }

  const instruction = chefInstruction?.trim();
  if (instruction) {
    lines.push('', 'Extra instruction from the cook:');
    lines.push(instruction);
  }

  lines.push('', 'Be warm and practical in the rationale. Respond with JSON only.');
  return lines.join('\n');
}

// ─── Output parser ────────────────────────────────────────────────────────────

/**
 * Tolerant JSON parser for the edge generate output.
 * Accepts:
 *   - bare JSON object { ingredients, steps, rationale }
 *   - fenced JSON block (```json ... ``` or ``` ... ```)
 * Returns null for any malformed or unparseable output.
 */
export function parseRemixOutput(
  output: unknown,
): { ingredients: Ingredient[]; steps: Step[]; rationale: string } | null {
  let obj: unknown = null;

  if (typeof output === 'string') {
    // Try fenced code block first, then bare JSON
    const fenced = output.match(/```(?:json)?\s*([\s\S]*?)```/);
    const toParse = fenced ? fenced[1]!.trim() : output.trim();
    try {
      obj = JSON.parse(toParse);
    } catch {
      return null;
    }
  } else if (output !== null && typeof output === 'object') {
    obj = output;
  } else {
    return null;
  }

  if (!obj || typeof obj !== 'object') return null;
  const parsed = obj as Record<string, unknown>;

  if (!Array.isArray(parsed.ingredients)) return null;
  if (!Array.isArray(parsed.steps)) return null;
  if (typeof parsed.rationale !== 'string') return null;

  // Map AI ingredients → Ingredient[]
  const ingredients: Ingredient[] = [];
  for (let i = 0; i < parsed.ingredients.length; i++) {
    const raw = parsed.ingredients[i];
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.name !== 'string' || !r.name.trim()) return null;
    ingredients.push({
      id: newId(),
      name: r.name.trim(),
      qty: typeof r.qty === 'number' ? r.qty : undefined,
      unit: typeof r.unit === 'string' && r.unit ? r.unit : undefined,
      note: typeof r.note === 'string' && r.note ? r.note : undefined,
      sortOrder: i,
    });
  }

  // Map AI steps → Step[]
  const steps: Step[] = [];
  for (let i = 0; i < parsed.steps.length; i++) {
    const raw = parsed.steps[i];
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const text = typeof r.text === 'string' ? r.text.trim() : '';
    if (!text) return null;
    steps.push({ id: newId(), text, sortOrder: i });
  }

  return { ingredients, steps, rationale: parsed.rationale };
}

// ─── remixWithFallback ────────────────────────────────────────────────────────

/**
 * Run the edge generate task through the container, falling back to the
 * deterministic applyConstraints engine if:
 *   - result.source === 'unavailable'
 *   - output is unparseable
 *   - the call throws
 *
 * Always resolves — never rejects. Capture/cook/save never block on AI.
 *
 * NOTE: Do NOT call emitProofEvent('ai_ran_local') here — generate is an
 * EDGE task, not on-device. The caller (Remix screen) calls
 * noteGracefulDegrade('shippie-ai') when source === 'deterministic'.
 */
export async function remixWithFallback(
  shippie: Pick<ShippieIframeSdk, 'ai'>,
  recipe: Recipe,
  constraints: Constraint[],
  profileFields?: Partial<TasteProfile>,
  chefInstruction?: string,
): Promise<RemixAiResult> {
  try {
    const prompt = buildRemixPrompt(recipe, constraints, profileFields, chefInstruction);
    const result = await shippie.ai.run({ task: 'generate', input: prompt });
    if (result.source === 'unavailable') {
      const fallback = applyConstraints(recipe, constraints);
      return { ...fallback, source: 'deterministic' };
    }
    const parsed = parseRemixOutput(result.output);
    if (parsed) {
      return { ...parsed, source: 'ai' };
    }
    // Unparseable output — graceful degradation
    const fallback = applyConstraints(recipe, constraints);
    return { ...fallback, source: 'deterministic' };
  } catch {
    const fallback = applyConstraints(recipe, constraints);
    return { ...fallback, source: 'deterministic' };
  }
}
