import { describe, expect, it } from 'bun:test';
import { buildRemixPrompt, parseRemixOutput, remixWithFallback, moodToDirective } from './remix-ai.ts';
import type { Recipe, Constraint, TasteProfile, CookNote, Mood } from './recipe-types.ts';

// ─── Minimal test factories ───────────────────────────────────────────────────

function makeRecipe(overrides?: Partial<Recipe>): Recipe {
  return {
    id: 'r1',
    title: 'Pasta Carbonara',
    servings: 4,
    ingredients: [
      { id: 'i1', name: 'spaghetti', qty: 200, unit: 'g', sortOrder: 0 },
      { id: 'i2', name: 'guanciale', qty: 100, unit: 'g', sortOrder: 1 },
      { id: 'i3', name: 'egg yolks', qty: 4, sortOrder: 2 },
      { id: 'i4', name: 'pecorino romano', qty: 50, unit: 'g', sortOrder: 3 },
    ],
    steps: [
      { id: 's1', text: 'Cook pasta in salted water until al dente.', sortOrder: 0 },
      { id: 's2', text: 'Crisp guanciale in a dry pan.', sortOrder: 1 },
      { id: 's3', text: 'Mix egg yolks and cheese off heat.', sortOrder: 2 },
    ],
    tags: ['italian', 'pasta'],
    createdAt: 0,
    updatedAt: 0,
    rootVersionId: 'v1',
    ...overrides,
  };
}

// ─── buildRemixPrompt ─────────────────────────────────────────────────────────

describe('buildRemixPrompt', () => {
  it('includes recipe title and servings', () => {
    const recipe = makeRecipe();
    const prompt = buildRemixPrompt(recipe, []);
    expect(prompt).toContain('Pasta Carbonara');
    expect(prompt).toContain('4');
  });

  it('includes ingredient names', () => {
    const recipe = makeRecipe();
    const prompt = buildRemixPrompt(recipe, []);
    expect(prompt).toContain('spaghetti');
    expect(prompt).toContain('guanciale');
    expect(prompt).toContain('pecorino romano');
  });

  it('includes constraint kind and value', () => {
    const constraints: Constraint[] = [
      { kind: 'diet', value: 'dairy-free' },
      { kind: 'allergy', value: 'egg' },
    ];
    const prompt = buildRemixPrompt(makeRecipe(), constraints);
    expect(prompt).toContain('diet: dairy-free');
    expect(prompt).toContain('allergy: egg');
  });

  it('includes profile fields when provided', () => {
    const profile: Partial<TasteProfile> = {
      diet: ['vegan'],
      allergies: ['nuts'],
      skill: 'beginner',
      cuisinesLoved: ['Italian', 'Mexican'],
      budget: 'thrifty',
    };
    const prompt = buildRemixPrompt(makeRecipe(), [], profile);
    expect(prompt).toContain('vegan');
    expect(prompt).toContain('nuts');
    expect(prompt).toContain('beginner');
    expect(prompt).toContain('Italian');
    expect(prompt).toContain('thrifty');
  });

  it('PRIVACY: structural exclusion — ingredient note flows in, CookNote body does not', () => {
    // Build a recipe whose first ingredient has a clearly visible sentinel note.
    const recipe = makeRecipe({
      ingredients: [
        { id: 'i1', name: 'spaghetti', qty: 200, unit: 'g', note: 'INGR_NOTE_visible', sortOrder: 0 },
        { id: 'i2', name: 'guanciale', qty: 100, unit: 'g', sortOrder: 1 },
      ],
    });
    const constraints: Constraint[] = [{ kind: 'diet', value: 'dairy-free' }];
    const profile: Partial<TasteProfile> = { diet: ['dairy-free'] };

    // CookNote with a distinct body sentinel — buildRemixPrompt has NO cookNotes
    // parameter so this body is structurally excluded, not just coincidentally absent.
    const secretNote: CookNote = {
      id: 'n1',
      recipeId: 'r1',
      body: 'COOKNOTE_BODY_secret',
      rating: 5,
      createdAt: 0,
    };

    const prompt = buildRemixPrompt(recipe, constraints, profile);

    // Proves recipe data DOES flow in (ingredient note is present in the prompt)
    expect(prompt).toContain('INGR_NOTE_visible');
    // Proves CookNote body is structurally excluded (no cookNotes param exists)
    expect(prompt).not.toContain(secretNote.body);
    expect(prompt).not.toContain('COOKNOTE_BODY_secret');
  });

  it('omits profile section when no profile provided', () => {
    const prompt = buildRemixPrompt(makeRecipe(), []);
    expect(prompt).not.toContain('Chef notes about this person');
  });

  it('omits profile section when profile has empty arrays', () => {
    const profile: Partial<TasteProfile> = {
      diet: [],
      allergies: [],
    };
    const prompt = buildRemixPrompt(makeRecipe(), [], profile);
    expect(prompt).not.toContain('Chef notes about this person');
  });

  it('includes step text', () => {
    const prompt = buildRemixPrompt(makeRecipe(), []);
    expect(prompt).toContain('Cook pasta in salted water');
  });
});

// ─── parseRemixOutput ─────────────────────────────────────────────────────────

const validOutput = {
  ingredients: [
    { name: 'oat milk', qty: 200, unit: 'ml', note: 'full-fat' },
    { name: 'plant-based butter', qty: 30, unit: 'g', note: null },
  ],
  steps: [
    { text: 'Warm oat milk gently.' },
    { text: 'Whisk in butter until melted.' },
  ],
  rationale: 'Swapped dairy for plant-based alternatives.',
};

describe('parseRemixOutput', () => {
  it('parses a bare object', () => {
    const result = parseRemixOutput(validOutput);
    expect(result).not.toBeNull();
    expect(result!.ingredients).toHaveLength(2);
    expect(result!.ingredients[0]!.name).toBe('oat milk');
    expect(result!.ingredients[0]!.qty).toBe(200);
    expect(result!.ingredients[0]!.unit).toBe('ml');
    expect(result!.ingredients[0]!.note).toBe('full-fat');
    expect(result!.steps).toHaveLength(2);
    expect(result!.rationale).toBe('Swapped dairy for plant-based alternatives.');
  });

  it('parses a JSON string', () => {
    const result = parseRemixOutput(JSON.stringify(validOutput));
    expect(result).not.toBeNull();
    expect(result!.ingredients).toHaveLength(2);
    expect(result!.steps).toHaveLength(2);
  });

  it('parses fenced JSON (```json ... ```)', () => {
    const fenced = `\`\`\`json\n${JSON.stringify(validOutput)}\n\`\`\``;
    const result = parseRemixOutput(fenced);
    expect(result).not.toBeNull();
    expect(result!.ingredients).toHaveLength(2);
  });

  it('parses fenced JSON without language tag', () => {
    const fenced = `\`\`\`\n${JSON.stringify(validOutput)}\n\`\`\``;
    const result = parseRemixOutput(fenced);
    expect(result).not.toBeNull();
    expect(result!.rationale).toBe('Swapped dairy for plant-based alternatives.');
  });

  it('returns null for plain string garbage', () => {
    expect(parseRemixOutput('this is not JSON at all')).toBeNull();
  });

  it('returns null for null input', () => {
    expect(parseRemixOutput(null)).toBeNull();
  });

  it('returns null for number input', () => {
    expect(parseRemixOutput(42)).toBeNull();
  });

  it('returns null when ingredients is missing', () => {
    const bad = { steps: [{ text: 'step' }], rationale: 'r' };
    expect(parseRemixOutput(bad)).toBeNull();
  });

  it('returns null when steps is missing', () => {
    const bad = { ingredients: [{ name: 'flour', qty: 100, unit: 'g', note: null }], rationale: 'r' };
    expect(parseRemixOutput(bad)).toBeNull();
  });

  it('returns null when rationale is missing', () => {
    const bad = { ingredients: [{ name: 'flour', qty: null, unit: null, note: null }], steps: [{ text: 'step' }] };
    expect(parseRemixOutput(bad)).toBeNull();
  });

  it('returns null for an empty step text', () => {
    const bad = { ingredients: [{ name: 'flour', qty: null, unit: null, note: null }], steps: [{ text: '' }], rationale: 'r' };
    expect(parseRemixOutput(bad)).toBeNull();
  });

  it('returns null for an ingredient with empty name', () => {
    const bad = { ingredients: [{ name: '', qty: null, unit: null, note: null }], steps: [{ text: 'step' }], rationale: 'r' };
    expect(parseRemixOutput(bad)).toBeNull();
  });

  it('assigns sequential sortOrder to ingredients', () => {
    const result = parseRemixOutput(validOutput);
    expect(result!.ingredients[0]!.sortOrder).toBe(0);
    expect(result!.ingredients[1]!.sortOrder).toBe(1);
  });

  it('assigns sequential sortOrder to steps', () => {
    const result = parseRemixOutput(validOutput);
    expect(result!.steps[0]!.sortOrder).toBe(0);
    expect(result!.steps[1]!.sortOrder).toBe(1);
  });

  it('assigns unique ids to each ingredient', () => {
    const result = parseRemixOutput(validOutput);
    const ids = result!.ingredients.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

// ─── remixWithFallback ────────────────────────────────────────────────────────

/** Make a mock shippie ai handle with a fixed response. */
function makeShippie(response: { source: 'local' | 'edge' | 'unavailable'; output: unknown }) {
  return {
    ai: {
      run: async (_req: unknown) => ({ task: 'generate' as const, ...response }),
      ready: async () => undefined,
      capabilities: async () => ({ availableTasks: [] as never[] }),
      preload: async () => undefined,
    },
  };
}

describe('remixWithFallback', () => {
  const recipe = makeRecipe();
  const constraints: Constraint[] = [{ kind: 'diet', value: 'dairy-free' }];

  it('returns ai result when AI succeeds with parseable output', async () => {
    const aiOutput = {
      ingredients: [{ name: 'olive oil', qty: 30, unit: 'ml', note: null }],
      steps: [{ text: 'Use olive oil instead of butter.' }],
      rationale: 'Replaced dairy with olive oil.',
    };
    const shippie = makeShippie({ source: 'edge', output: aiOutput });
    const result = await remixWithFallback(shippie, recipe, constraints);
    expect(result.source).toBe('ai');
    expect(result.ingredients[0]!.name).toBe('olive oil');
    expect(result.rationale).toBe('Replaced dairy with olive oil.');
  });

  it('falls back to deterministic when source is unavailable', async () => {
    const shippie = makeShippie({ source: 'unavailable', output: null });
    const result = await remixWithFallback(shippie, recipe, constraints);
    expect(result.source).toBe('deterministic');
    expect(result.ingredients).toBeDefined();
    expect(result.rationale).toBeTruthy();
  });

  it('falls back to deterministic when AI output is unparseable', async () => {
    const shippie = makeShippie({ source: 'edge', output: 'not valid json at all ##' });
    const result = await remixWithFallback(shippie, recipe, constraints);
    expect(result.source).toBe('deterministic');
  });

  it('falls back to deterministic when AI throws', async () => {
    const shippie = {
      ai: {
        run: async (_req: unknown): Promise<{ task: 'generate'; source: 'local' | 'edge' | 'unavailable'; output: unknown }> => {
          throw new Error('Network error');
        },
        ready: async () => undefined,
        capabilities: async () => ({ availableTasks: [] as never[] }),
        preload: async () => undefined,
      },
    };
    const result = await remixWithFallback(shippie, recipe, constraints);
    expect(result.source).toBe('deterministic');
  });

  it('never throws — always resolves', async () => {
    const shippie = {
      ai: {
        run: async (_req: unknown): Promise<{ task: 'generate'; source: 'local' | 'edge' | 'unavailable'; output: unknown }> => {
          throw new Error('Catastrophic failure');
        },
        ready: async () => undefined,
        capabilities: async () => ({ availableTasks: [] as never[] }),
        preload: async () => undefined,
      },
    };
    // Should not throw
    const result = await remixWithFallback(shippie, recipe, []);
    expect(result).toBeDefined();
    expect(result.source).toBe('deterministic');
  });

  it('fallback result has valid ingredients and steps', async () => {
    const shippie = makeShippie({ source: 'unavailable', output: null });
    const result = await remixWithFallback(shippie, recipe, []);
    expect(Array.isArray(result.ingredients)).toBe(true);
    expect(Array.isArray(result.steps)).toBe(true);
  });

  it('passes profile fields into the prompt (smoke test via fallback path)', async () => {
    // We can't observe the prompt directly on the fallback path, but we can
    // verify that passing profileFields does not cause an error.
    const profile: Partial<TasteProfile> = { diet: ['vegan'], skill: 'home' };
    const shippie = makeShippie({ source: 'unavailable', output: null });
    const result = await remixWithFallback(shippie, recipe, constraints, profile);
    expect(result.source).toBe('deterministic');
    expect(result.ingredients).toBeDefined();
  });

  it("never-rejects invariant: error thrown inside buildRemixPrompt resolves to deterministic", async () => {
    // Force buildRemixPrompt to throw by making recipe.title a getter that throws.
    // applyConstraints never reads recipe.title so the fallback succeeds.
    // This test would FAIL before the fix (prompt build was outside the try block).
    const badRecipe = {
      ...makeRecipe(),
      get title(): string { throw new Error('title getter throws'); },
    } as unknown as Recipe;
    const shippie = makeShippie({ source: 'edge', output: null });
    // Must resolve (never reject), and source must be deterministic
    const result = await remixWithFallback(shippie, badRecipe, []);
    expect(result.source).toBe('deterministic');
    expect(Array.isArray(result.ingredients)).toBe(true);
  });

  it("source:'local' with parseable output yields result.source==='ai'", async () => {
    const aiOutput = {
      ingredients: [{ name: 'olive oil', qty: 30, unit: 'ml', note: null }],
      steps: [{ text: 'Use olive oil instead of butter.' }],
      rationale: 'Replaced dairy with olive oil.',
    };
    const shippie = makeShippie({ source: 'local', output: aiOutput });
    const result = await remixWithFallback(shippie, recipe, constraints);
    expect(result.source).toBe('ai');
    expect(result.ingredients[0]!.name).toBe('olive oil');
  });
});

// ─── moodToDirective ──────────────────────────────────────────────────────────

describe('moodToDirective', () => {
  const cases: [Mood, string][] = [
    ['comfort', 'hearty and comforting'],
    ['light', 'lighter and healthier'],
    ['quick', 'ready in ≤30 min, fewer steps'],
    ['fancy', 'elevate with restaurant technique and presentation'],
    ['use-what-i-have', 'use only common pantry staples'],
  ];

  for (const [mood, expected] of cases) {
    it(`returns "${expected}" for mood "${mood}"`, () => {
      expect(moodToDirective(mood)).toBe(expected);
    });
  }
});

// ─── buildRemixPrompt — mood integration ─────────────────────────────────────

describe('buildRemixPrompt — mood constraints', () => {
  it('includes Mood directive line when a mood constraint is present', () => {
    const constraints: Constraint[] = [{ kind: 'mood', value: 'comfort' }];
    const prompt = buildRemixPrompt(makeRecipe(), constraints);
    expect(prompt).toContain('Mood: hearty and comforting');
  });

  it('does NOT emit mood in the generic Constraints loop', () => {
    const constraints: Constraint[] = [{ kind: 'mood', value: 'quick' }];
    const prompt = buildRemixPrompt(makeRecipe(), constraints);
    // Should contain the directive form, not "- mood: quick"
    expect(prompt).not.toContain('- mood:');
    expect(prompt).toContain('Mood: ready in ≤30 min, fewer steps');
  });

  it('does NOT include a Mood line when no mood constraint is present', () => {
    const constraints: Constraint[] = [{ kind: 'diet', value: 'vegan' }];
    const prompt = buildRemixPrompt(makeRecipe(), constraints);
    expect(prompt).not.toContain('Mood:');
  });

  it('renders both mood directive and non-mood constraints without duplication', () => {
    const constraints: Constraint[] = [
      { kind: 'mood', value: 'light' },
      { kind: 'diet', value: 'vegan' },
    ];
    const prompt = buildRemixPrompt(makeRecipe(), constraints);
    expect(prompt).toContain('Mood: lighter and healthier');
    expect(prompt).toContain('- diet: vegan');
    // mood must NOT appear in the constraints loop
    expect(prompt).not.toContain('- mood:');
    // Only one Mood line
    const moodMatches = prompt.match(/^Mood:/gm);
    expect(moodMatches).toHaveLength(1);
  });

  it('PRIVACY: CookNote body absent even with mood constraint', () => {
    const recipe = makeRecipe({
      ingredients: [{ id: 'i1', name: 'spaghetti', qty: 200, unit: 'g', note: 'INGR_NOTE_visible', sortOrder: 0 }],
    });
    const constraints: Constraint[] = [{ kind: 'mood', value: 'fancy' }];
    const secretNote: CookNote = { id: 'n1', recipeId: 'r1', body: 'COOKNOTE_BODY_secret', rating: 5, createdAt: 0 };
    const prompt = buildRemixPrompt(recipe, constraints);
    expect(prompt).toContain('INGR_NOTE_visible');
    expect(prompt).not.toContain(secretNote.body);
  });
});
