// palate. — recipe text parser
// parseRecipeText(raw, opts?) → Recipe
//
// Header-based: sections under "Ingredients:" / "Method:" / "Steps:" / "Instructions:"
// Fallback (headerless): leading-quantity heuristic for ingredient lines.

import type { Ingredient, Step, Recipe } from './recipe-types.ts';
import { makeRecipe } from './recipe-types.ts';
import { newId } from './id.ts';

// ─── Unicode fraction map ─────────────────────────────────────────────────────

const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

const UNICODE_FRAC_CHARS = Object.keys(UNICODE_FRACTIONS).join('');

// ─── Known unit tokens ────────────────────────────────────────────────────────

const UNIT_ALIASES: Record<string, string> = {
  g: 'g', gram: 'g', grams: 'g',
  kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  ml: 'ml',
  l: 'l', liter: 'l', litre: 'l', liters: 'l', litres: 'l',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  cup: 'cup', cups: 'cup',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  piece: 'piece', pieces: 'piece', pcs: 'piece', pc: 'piece',
};

// ─── Leading-quantity pattern ─────────────────────────────────────────────────

// Matches a line that begins with a digit, unicode fraction, or mixed number.
const LEADING_QTY_RE = new RegExp(`^\\s*(?:\\d|[${UNICODE_FRAC_CHARS}])`);

// A NUMBERED METHOD STEP: "1. Beat together…", "2) Fold in…". The number is a
// list ordinal, NOT a quantity — the giveaway is a period/paren immediately
// after the number FOLLOWED BY WHITESPACE. This deliberately does NOT match a
// real quantity like "1.5 cups" (period followed by a digit) or "200 g flour"
// / "1 cup milk" (no period after the number). Without this, headerless recipes
// with numbered steps mis-file every step into the ingredient list, and a later
// diet remix then swaps "butter"/"milk" inside the step sentences → garbage.
const NUMBERED_STEP_RE = /^\s*\d{1,2}\s*[.)]\s+\S/;

// ─── List markers + metadata + group sub-headers ──────────────────────────────

// Bullet / list markers that commonly prefix ingredient (and step) lines.
const BULLET_RE = /^\s*[-–—•*·▢□◦‣▪]+\s+/;

// Recipe metadata lines that are neither ingredients nor steps.
const META_LINE_RE =
  /^(?:serves?|servings?|yields?|makes|prep(?:\s*time)?|cook(?:\s*time)?|total(?:\s*time)?|inactive(?:\s*time)?|ready in|difficulty|course|cuisine|calories|nutrition|category|author|notes?)\b/i;

// A group sub-header inside an ingredient list, e.g. "For the sauce:" or
// "Topping:". Ends with a colon and carries no quantity.
const GROUP_HEADER_RE = /^(?!.*\d).{1,40}:$/;

function stripBullet(line: string): string {
  return line.replace(BULLET_RE, '').trim();
}

// ─── Section header patterns ──────────────────────────────────────────────────

const INGREDIENT_HEADER_RE = /^(?:ingredients?|what you['’]?ll need|you['’]?ll need|you will need)\s*:?\s*$/i;
const STEP_HEADER_RE = /^(?:method|steps?|instructions?|directions?|preparation)\s*:?\s*$/i;

// ─── Public: parseIngredientLine ──────────────────────────────────────────────

/** Parse a single ingredient line into a structured Ingredient (or null if unparseable). */
export function parseIngredientLine(line: string, sortOrder = 0): Ingredient | null {
  // Strip any leading list marker ("- ", "• ", "* ") so "- 200 g flour" parses
  // exactly like "200 g flour".
  const trimmed = stripBullet(line.trim());
  if (!trimmed) return null;

  // Pull a trailing parenthetical into a note: "1 onion (finely chopped)".
  let note: string | undefined;
  let working = trimmed;
  const parenMatch = working.match(/\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    note = parenMatch[1]!.trim();
    working = working.slice(0, parenMatch.index).trim();
  }

  let rest = working;
  let qty: number | undefined;

  // ── 1. Try to extract a leading quantity ──────────────────────────────────

  // Mixed number with unicode fraction: "1½" or "1 ½"
  const mixedMatch = rest.match(new RegExp(`^(\\d+)\\s*([${UNICODE_FRAC_CHARS}])\\s*`));
  if (mixedMatch) {
    const whole = parseInt(mixedMatch[1]!, 10);
    const frac = UNICODE_FRACTIONS[mixedMatch[2]!] ?? 0;
    qty = whole + frac;
    rest = rest.slice(mixedMatch[0]!.length);
  } else {
    // Pure unicode fraction: "½"
    const unicodeMatch = rest.match(new RegExp(`^([${UNICODE_FRAC_CHARS}])\\s*`));
    if (unicodeMatch) {
      qty = UNICODE_FRACTIONS[unicodeMatch[1]!];
      rest = rest.slice(unicodeMatch[0]!.length);
    } else {
      // Slash fraction: "1/2"
      const slashMatch = rest.match(/^(\d+)\/(\d+)\s*/);
      if (slashMatch) {
        const num = parseInt(slashMatch[1]!, 10);
        const den = parseInt(slashMatch[2]!, 10);
        qty = den !== 0 ? num / den : undefined;
        rest = rest.slice(slashMatch[0]!.length);
      } else {
        // Regular decimal/integer (allow comma as decimal sep)
        const numMatch = rest.match(/^(\d+(?:[.,]\d+)?)\s*/);
        if (numMatch) {
          qty = parseFloat(numMatch[1]!.replace(',', '.'));
          rest = rest.slice(numMatch[0]!.length);
        }
      }
    }
  }

  // ── 1b. Drop a range upper bound ("1-2 cups", "1 to 2 cups") — keep the
  //         lower bound as the canonical quantity for scaling. ──────────────
  if (qty !== undefined) {
    const rangeMatch = rest.match(/^\s*(?:-|–|—|to)\s*\d+(?:[.,]\d+)?\s*/);
    if (rangeMatch) rest = rest.slice(rangeMatch[0].length);
  }

  // ── 2. Tokenize the remainder and check for a unit token ──────────────────

  const words = rest.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  let unit: string | undefined;
  const firstLower = words[0]!.toLowerCase();
  const resolvedUnit = UNIT_ALIASES[firstLower];
  if (resolvedUnit !== undefined) {
    unit = resolvedUnit;
    words.shift(); // consume the unit word
    // "1 cup of flour" → drop the connecting "of"
    if (words[0]?.toLowerCase() === 'of') words.shift();
  }

  const name = words.join(' ').trim();
  if (!name) return null;

  return {
    id: newId(),
    name,
    note,
    qty,
    unit,
    sortOrder,
  };
}

// ─── Public: parseSteps ───────────────────────────────────────────────────────

/**
 * Extract a timer duration (in seconds) from a step's text — e.g.
 * "cook for 3 minutes" → 180, "rest 1 hour" → 3600, "30 seconds" → 30.
 * Returns undefined when no duration is present. Pure.
 */
export function extractStepTimerSeconds(text: string): number | undefined {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i);
  if (!m || !m[1] || !m[2]) return undefined;
  const value = parseFloat(m[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = m[2].toLowerCase();
  if (unit.startsWith('h')) return Math.round(value * 3600);
  if (unit.startsWith('s')) return Math.round(value);
  return Math.round(value * 60); // minutes
}

/** Parse an array of raw step lines into Step objects, stripping leading numbering. */
export function parseSteps(lines: string[]): Step[] {
  const result: Step[] = [];
  let sortOrder = 0;
  for (const rawLine of lines.flatMap(splitInlineStepLine)) {
    const line = rawLine.trim();
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Strip list markers, "Step 1:" labels, and "1." / "1)" numbering.
    const text = trimmed
      .replace(BULLET_RE, '')
      .replace(/^step\s*\d+\s*[:.)-]?\s*/i, '')
      .replace(/^\d+[.)]\s*/, '')
      .trim();
    if (!text) continue;
    const timerSeconds = extractStepTimerSeconds(text);
    result.push({ id: newId(), text, sortOrder: sortOrder++, ...(timerSeconds != null ? { timerSeconds } : {}) });
  }
  return result;
}

function splitInlineStepLine(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  const markers = Array.from(trimmed.matchAll(/(?:^|\s)(?:step\s*)?\d+\s*[:.)-]\s*/gi));
  if (markers.length <= 1) return [trimmed];
  return markers.map((marker, index) => {
    const markerIndex = marker.index ?? 0;
    const start = marker[0].startsWith(' ') ? markerIndex + 1 : markerIndex;
    const nextMarker = markers[index + 1];
    const end = nextMarker ? nextMarker.index ?? trimmed.length : trimmed.length;
    return trimmed.slice(start, end).trim();
  }).filter(Boolean);
}

// ─── Internal: splitSections ──────────────────────────────────────────────────

interface Sections {
  title: string;
  servings?: number;
  ingredientLines: string[];
  stepLines: string[];
  hasHeaders: boolean;
}

const SERVINGS_RE = /^(?:serves?|servings?|yields?|makes)\s*:?\s*(?:about\s+)?(\d+(?:[.,]\d+)?)/i;

export function parseServingsLine(line: string): number | undefined {
  const match = line.trim().match(SERVINGS_RE);
  if (!match?.[1]) return undefined;
  const servings = Math.round(parseFloat(match[1].replace(',', '.')));
  if (!Number.isFinite(servings) || servings <= 0) return undefined;
  return servings;
}

function splitSections(raw: string): Sections {
  const lines = raw.split('\n');
  const ingredientLines: string[] = [];
  const stepLines: string[] = [];

  type Kind = 'none' | 'ingredients' | 'steps';
  let current: Kind = 'none';
  let title = '';
  let titleFound = false;
  let hasHeaders = false;
  let servings: number | undefined;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (!titleFound) {
      title = trimmed;
      titleFound = true;
      continue;
    }

    if (INGREDIENT_HEADER_RE.test(trimmed)) {
      current = 'ingredients';
      hasHeaders = true;
      continue;
    }
    if (STEP_HEADER_RE.test(trimmed)) {
      current = 'steps';
      hasHeaders = true;
      continue;
    }

    // Keep serving metadata; skip the rest ("Prep time: 20 min", etc.).
    const parsedServings = parseServingsLine(trimmed);
    if (parsedServings != null) {
      servings = parsedServings;
      continue;
    }
    if (META_LINE_RE.test(trimmed)) continue;

    if (current === 'ingredients') {
      // Drop group sub-headers like "For the sauce:" — they carry no ingredient.
      if (GROUP_HEADER_RE.test(stripBullet(trimmed))) continue;
      ingredientLines.push(trimmed);
    } else if (current === 'steps') {
      stepLines.push(trimmed);
    }
  }

  return { title, servings, ingredientLines, stepLines, hasHeaders };
}

// ─── Public: parseRecipeText ──────────────────────────────────────────────────

export interface ParseOpts {
  title?: string;
}

/**
 * Parse a pasted or manually typed recipe block into a Recipe.
 *
 * Strategy:
 *  1. Header-based: sections demarcated by "Ingredients:" / "Method:" etc.
 *  2. Fallback (headerless): leading-quantity heuristic separates ingredients
 *     from step-like prose.
 */
export function parseRecipeText(raw: string, opts?: ParseOpts): Recipe {
  const sections = splitSections(raw);
  const title = opts?.title ?? sections.title ?? 'Untitled Recipe';

  let ingredients: Ingredient[];
  let steps: Step[];

  if (sections.hasHeaders) {
    // ── Header-based path ──────────────────────────────────────────────────
    ingredients = sections.ingredientLines
      .map((line, i) => parseIngredientLine(line, i))
      .filter((i): i is Ingredient => i !== null);

    steps = parseSteps(sections.stepLines);
  } else {
    // ── Headerless fallback: leading-qty lines → ingredients, rest → steps ─
    const allLines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    // Drop the first line (title)
    const bodyLines = allLines.slice(1);

    const ingLines: string[] = [];
    const stpLines: string[] = [];

    for (const line of bodyLines) {
      const parsedServings = parseServingsLine(line);
      if (parsedServings != null) {
        sections.servings = parsedServings;
        continue;
      }
      if (META_LINE_RE.test(line)) continue;
      // A numbered method step ("1. Beat…") is prose, NOT an ingredient — route
      // it to steps before the quantity heuristic claims it. Strip the ordinal.
      if (NUMBERED_STEP_RE.test(line)) {
        stpLines.push(line.replace(/^\s*\d{1,2}\s*[.)]\s+/, '').trim());
        continue;
      }
      const bulleted = BULLET_RE.test(line);
      const stripped = stripBullet(line);
      // An ingredient line either starts with a quantity, or is bulleted (the
      // two near-universal signals in pasted recipes). Everything else is prose
      // and becomes a step.
      if (LEADING_QTY_RE.test(stripped) || bulleted) {
        ingLines.push(stripped);
      } else {
        stpLines.push(stripped);
      }
    }

    ingredients = ingLines
      .map((line, i) => parseIngredientLine(line, i))
      .filter((i): i is Ingredient => i !== null);

    steps = parseSteps(stpLines);
  }

  return makeRecipe({ title, servings: sections.servings, ingredients, steps });
}
