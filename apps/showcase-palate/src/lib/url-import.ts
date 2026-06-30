// palate. — schema.org Recipe parser
// parseSchemaOrgRecipe(html: string): Recipe | null
//
// Extracts <script type="application/ld+json"> blocks from HTML,
// finds a JSON-LD object of @type "Recipe", and maps it to our Recipe shape.
//
// Handles:
//   • Top-level Recipe object:  { "@type": "Recipe", ... }
//   • @graph array:             { "@graph": [ ..., { "@type": "Recipe", ... }, ... ] }
//   • Root array:               [ { "@type": "Recipe", ... }, ... ]
//
// This module is PURE and fully offline — it never fetches anything.
// The caller is responsible for supplying the HTML string.

import type { Recipe, Ingredient, Step } from './recipe-types.ts';
import { makeRecipe } from './recipe-types.ts';
import { parseIngredientLine, parseSteps } from './parse.ts';

// ─── Internal: JSON-LD extraction ────────────────────────────────────────────

/** Extract all text contents of <script type="application/ld+json"> tags. */
function extractJsonLdBlocks(html: string): string[] {
  const blocks: string[] = [];
  // Match <script type="application/ld+json"> ... </script>
  // Use a regex that handles optional whitespace and case variation in the attribute.
  const scriptRe = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = scriptRe.exec(html)) !== null) {
    const content = m[1];
    if (content) blocks.push(content.trim());
  }
  return blocks;
}

// ─── Internal: JSON-LD node discovery ────────────────────────────────────────

type JsonLdNode = Record<string, unknown>;

/** Return true if the node has @type "Recipe" (case-insensitive string match). */
function isRecipeNode(node: unknown): node is JsonLdNode {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  const t = (node as JsonLdNode)['@type'];
  if (typeof t === 'string') return t.toLowerCase() === 'recipe';
  if (Array.isArray(t)) return t.some((v) => typeof v === 'string' && v.toLowerCase() === 'recipe');
  return false;
}

/** Find the first Recipe node within a parsed JSON-LD value. */
function findRecipeNode(parsed: unknown): JsonLdNode | null {
  // Case 1: top-level Recipe object
  if (isRecipeNode(parsed)) return parsed as JsonLdNode;

  // Case 2: root-level array (e.g. [ {BreadcrumbList}, {Recipe} ])
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const found = findRecipeNode(item);
      if (found) return found;
    }
    return null;
  }

  // Case 3: @graph array (e.g. Yoast SEO format)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const graph = (parsed as JsonLdNode)['@graph'];
    if (Array.isArray(graph)) {
      for (const item of graph) {
        const found = findRecipeNode(item);
        if (found) return found;
      }
    }
  }

  return null;
}

// ─── Internal: field mappers ──────────────────────────────────────────────────

/** Parse recipeYield (string or number) to a servings integer. */
function parseYield(raw: unknown): number {
  if (typeof raw === 'number') return Math.max(1, Math.round(raw));
  if (typeof raw === 'string') {
    // "8 slices", "8 servings", "4", "Makes 6", etc.
    const m = raw.match(/\d+/);
    if (m) return Math.max(1, parseInt(m[0], 10));
  }
  if (Array.isArray(raw) && raw.length > 0) return parseYield(raw[0]);
  return 2; // sensible default
}

/** Map recipeIngredient[] (array of strings) to Ingredient[]. */
function mapIngredients(raw: unknown): Ingredient[] {
  if (!Array.isArray(raw)) return [];
  const result: Ingredient[] = [];
  let sortOrder = 0;
  for (const item of raw) {
    if (typeof item === 'string') {
      const ing = parseIngredientLine(item, sortOrder);
      if (ing) {
        result.push(ing);
        sortOrder++;
      }
    }
  }
  return result;
}

/** Map recipeInstructions (string | string[] | HowToStep[]) to Step[]. */
function mapSteps(raw: unknown): Step[] {
  if (!raw) return [];

  const collectLines = (item: unknown): string[] => {
    if (typeof item === 'string') return splitInstructionText(item);
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const node = item as Record<string, unknown>;
      // HowToStep has a "text" property; HowToSection may have "itemListElement"
      if (Array.isArray(node['itemListElement'])) {
        return node['itemListElement'].flatMap(collectLines);
      }
      if (typeof node['text'] === 'string') return splitInstructionText(node['text']);
      if (typeof node['name'] === 'string' && isInstructionLikeName(node['name'])) {
        return splitInstructionText(node['name']);
      }
    }
    return [];
  };

  const lines: string[] = [];
  if (typeof raw === 'string') {
    lines.push(...splitInstructionText(raw));
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      lines.push(...collectLines(item));
    }
  }

  return parseSteps(lines);
}

function splitInstructionText(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const lineParts = trimmed.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  if (lineParts.length > 1) return lineParts;
  if (/(?:^|\s)(?:step\s*)?\d+\s*[:.)-]\s*/i.test(trimmed)) return [trimmed];
  const sentenceParts = trimmed
    .match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)
    ?.map((part) => part.trim())
    .filter(Boolean) ?? [];
  return sentenceParts.length > 1 ? sentenceParts : [trimmed];
}

function isInstructionLikeName(name: string): boolean {
  return /\b(heat|mix|stir|bake|cook|simmer|whisk|chop|slice|serve|rest|fold|fry|roast|blend|pour|add)\b/i.test(name);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Parse schema.org Recipe JSON-LD embedded in an HTML page.
 *
 * Returns a Recipe on success, or null if:
 *   - no JSON-LD is present
 *   - no Recipe type is found
 *   - JSON is malformed
 *
 * Never throws.
 */
export function parseSchemaOrgRecipe(html: string): Recipe | null {
  const blocks = extractJsonLdBlocks(html);
  if (blocks.length === 0) return null;

  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block);

      const node = findRecipeNode(parsed);
      if (!node) continue;

      const title =
        typeof node['name'] === 'string' ? node['name'].trim() : 'Untitled Recipe';
      const servings = parseYield(node['recipeYield']);
      const ingredients = mapIngredients(node['recipeIngredient']);
      const steps = mapSteps(node['recipeInstructions']);

      return makeRecipe({ title, servings, ingredients, steps });
    } catch {
      // malformed JSON or pathological node shape — try next block
      continue;
    }
  }

  return null;
}
