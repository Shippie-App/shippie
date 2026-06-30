// palate. — url-import tests
// All tests are fully offline: they pass HTML strings directly to the parser.

import { describe, it, expect } from 'bun:test';
import { parseSchemaOrgRecipe } from './url-import.ts';

// ── Fixture A: top-level Recipe JSON-LD (typical food blog format) ─────────────

const FIXTURE_TOP_LEVEL = `<!DOCTYPE html>
<html>
<head>
  <title>Banana Bread</title>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Recipe",
    "name": "Classic Banana Bread",
    "recipeYield": "8 slices",
    "recipeIngredient": [
      "3 ripe bananas",
      "200 g plain flour",
      "150 g sugar",
      "2 eggs",
      "80 g melted butter",
      "1 tsp baking powder",
      "½ tsp salt"
    ],
    "recipeInstructions": [
      {
        "@type": "HowToStep",
        "text": "Preheat oven to 180°C and grease a loaf tin."
      },
      {
        "@type": "HowToStep",
        "text": "Mash the bananas in a large bowl."
      },
      {
        "@type": "HowToStep",
        "text": "Add sugar, eggs, and melted butter; stir to combine."
      },
      {
        "@type": "HowToStep",
        "text": "Fold in flour, baking powder, and salt until just combined."
      },
      {
        "@type": "HowToStep",
        "text": "Pour into tin and bake for 55 minutes until a skewer comes out clean."
      }
    ]
  }
  </script>
</head>
<body><p>Delicious banana bread recipe.</p></body>
</html>`;

// ── Fixture B: @graph array format (Yoast SEO / Wikidata style) ───────────────

const FIXTURE_GRAPH = `<!DOCTYPE html>
<html>
<head>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "name": "Pasta Carbonara — Classic Italian",
        "url": "https://example.com/carbonara"
      },
      {
        "@type": "Recipe",
        "name": "Pasta Carbonara",
        "recipeYield": 4,
        "recipeIngredient": [
          "400g spaghetti",
          "200g guanciale or pancetta",
          "4 large egg yolks",
          "100g Pecorino Romano, grated",
          "black pepper to taste"
        ],
        "recipeInstructions": "Cook pasta in salted boiling water. Fry guanciale until crisp. Mix egg yolks with cheese. Drain pasta, combine with guanciale, then off heat stir in egg mixture."
      }
    ]
  }
  </script>
</head>
<body></body>
</html>`;

// ── Fixture C: array of JSON-LD objects (multiple scripts or array root) ───────

const FIXTURE_ARRAY_ROOT = `<!DOCTYPE html>
<html>
<head>
  <script type="application/ld+json">
  [
    { "@type": "BreadcrumbList", "itemListElement": [] },
    {
      "@type": "Recipe",
      "name": "Simple Tomato Soup",
      "recipeYield": "2",
      "recipeIngredient": ["4 tomatoes", "1 onion", "500 ml vegetable stock"],
      "recipeInstructions": [
        "Chop tomatoes and onion.",
        "Simmer in stock for 20 minutes.",
        "Blend until smooth."
      ]
    }
  ]
  </script>
</head>
<body></body>
</html>`;

// ── No-recipe page ────────────────────────────────────────────────────────────

const FIXTURE_NO_RECIPE = `<!DOCTYPE html>
<html>
<head>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Article",
    "name": "10 Cooking Tips",
    "author": "Chef Bob"
  }
  </script>
</head>
<body><p>No recipe here.</p></body>
</html>`;

// ── Page with no JSON-LD at all ───────────────────────────────────────────────

const FIXTURE_NO_JSONLD = `<html><body><h1>Plain page</h1></body></html>`;

// ── Malformed JSON ────────────────────────────────────────────────────────────

const FIXTURE_MALFORMED = `<!DOCTYPE html>
<html>
<head>
  <script type="application/ld+json">
  { "@type": "Recipe", "name": "Broken, INVALID JSON }{{{
  </script>
</head>
<body></body>
</html>`;

// ─────────────────────────────────────────────────────────────────────────────

describe('parseSchemaOrgRecipe', () => {
  // ── Fixture A: top-level Recipe ─────────────────────────────────────────────

  it('parses a top-level Recipe from JSON-LD', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_TOP_LEVEL);
    expect(recipe).not.toBeNull();
    expect(recipe!.title).toBe('Classic Banana Bread');
  });

  it('extracts ingredients from top-level Recipe', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_TOP_LEVEL);
    expect(recipe!.ingredients.length).toBe(7);
    // Quantity + unit extraction from "200 g plain flour"
    const flour = recipe!.ingredients.find((i) => i.name.includes('flour'));
    expect(flour).toBeDefined();
    expect(flour!.qty).toBe(200);
    expect(flour!.unit).toBe('g');
  });

  it('extracts HowToStep instructions', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_TOP_LEVEL);
    expect(recipe!.steps.length).toBe(5);
    expect(recipe!.steps[0]!.text).toContain('Preheat oven');
  });

  it('parses recipeYield string to servings number', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_TOP_LEVEL);
    expect(recipe!.servings).toBe(8);
  });

  it('unicode fraction in ingredient is parsed', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_TOP_LEVEL);
    const salt = recipe!.ingredients.find((i) => i.name === 'salt');
    expect(salt).toBeDefined();
    expect(salt!.qty).toBeCloseTo(0.5);
    expect(salt!.unit).toBe('tsp');
  });

  // ── Fixture B: @graph ────────────────────────────────────────────────────────

  it('finds Recipe inside @graph array', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_GRAPH);
    expect(recipe).not.toBeNull();
    expect(recipe!.title).toBe('Pasta Carbonara');
  });

  it('parses recipeYield number directly', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_GRAPH);
    expect(recipe!.servings).toBe(4);
  });

  it('splits string recipeInstructions into cookable steps', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_GRAPH);
    expect(recipe!.steps.length).toBe(4);
    expect(recipe!.steps[0]!.text).toContain('Cook pasta');
    expect(recipe!.steps[3]!.text).toContain('off heat');
  });

  // ── Fixture C: root array ────────────────────────────────────────────────────

  it('finds Recipe in a root-level JSON-LD array', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_ARRAY_ROOT);
    expect(recipe).not.toBeNull();
    expect(recipe!.title).toBe('Simple Tomato Soup');
  });

  it('parses array-of-strings recipeInstructions', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_ARRAY_ROOT);
    expect(recipe!.steps.length).toBe(3);
    expect(recipe!.steps[1]!.text).toContain('Simmer');
  });

  it('parses recipeYield string "2" to servings 2', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_ARRAY_ROOT);
    expect(recipe!.servings).toBe(2);
  });

  it('flattens nested HowToSection instruction blocks', () => {
    const html = `<!DOCTYPE html>
<html><head>
  <script type="application/ld+json">
  {
    "@type": "Recipe",
    "name": "Sectioned Curry",
    "recipeYield": "3 servings",
    "recipeIngredient": ["1 tbsp oil", "1 onion", "400 g chickpeas"],
    "recipeInstructions": [
      {
        "@type": "HowToSection",
        "name": "Base",
        "itemListElement": [
          { "@type": "HowToStep", "text": "Heat oil for 1 minute." },
          { "@type": "HowToStep", "text": "Cook onion until soft." }
        ]
      },
      {
        "@type": "HowToSection",
        "name": "Finish",
        "itemListElement": [
          { "@type": "HowToStep", "text": "Add chickpeas and simmer for 10 minutes." }
        ]
      }
    ]
  }
  </script>
</head><body></body></html>`;
    const recipe = parseSchemaOrgRecipe(html);
    expect(recipe).not.toBeNull();
    expect(recipe!.steps.map((step) => step.text)).toEqual([
      'Heat oil for 1 minute.',
      'Cook onion until soft.',
      'Add chickpeas and simmer for 10 minutes.',
    ]);
    expect(recipe!.steps[2]!.timerSeconds).toBe(600);
  });

  // ── Null cases ───────────────────────────────────────────────────────────────

  it('returns null when JSON-LD has no Recipe type', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_NO_RECIPE);
    expect(recipe).toBeNull();
  });

  it('returns null when page has no JSON-LD at all', () => {
    const recipe = parseSchemaOrgRecipe(FIXTURE_NO_JSONLD);
    expect(recipe).toBeNull();
  });

  it('returns null for malformed JSON and does not throw', () => {
    expect(() => {
      const result = parseSchemaOrgRecipe(FIXTURE_MALFORMED);
      expect(result).toBeNull();
    }).not.toThrow();
  });

  // ── Pathological shape: valid JSON-LD Recipe but exotic/broken fields ─────────

  it('does not throw and skips a block with a pathological node shape', () => {
    // A Recipe node whose fields are deeply pathological objects — exercises the
    // widened try/catch that covers the entire parse→map→makeRecipe pipeline.
    const pathologicalHtml = `<!DOCTYPE html>
<html><head>
  <script type="application/ld+json">
  {
    "@type": "Recipe",
    "name": { "not": "a string" },
    "recipeYield": { "circular": "structure" },
    "recipeIngredient": { "not": "an array" },
    "recipeInstructions": 12345
  }
  </script>
</head><body></body></html>`;
    // Should not throw; may return null or a Recipe with defaults.
    expect(() => parseSchemaOrgRecipe(pathologicalHtml)).not.toThrow();
  });

  // ── Empty-ingredient policy: step-only recipes are valid ─────────────────────

  it('returns a Recipe (not null) when recipeIngredient is empty', () => {
    const stepOnlyHtml = `<!DOCTYPE html>
<html><head>
  <script type="application/ld+json">
  {
    "@type": "Recipe",
    "name": "Stripped",
    "recipeIngredient": [],
    "recipeInstructions": [{ "@type": "HowToStep", "text": "Just do it." }]
  }
  </script>
</head><body></body></html>`;
    const recipe = parseSchemaOrgRecipe(stepOnlyHtml);
    expect(recipe).not.toBeNull();
    expect(recipe!.title).toBe('Stripped');
    expect(recipe!.ingredients).toHaveLength(0);
    expect(recipe!.steps.length).toBeGreaterThan(0);
  });
});
