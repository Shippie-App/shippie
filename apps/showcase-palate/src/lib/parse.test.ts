import { describe, expect, it } from 'bun:test';
import { parseRecipeText, parseIngredientLine, parseSteps, extractStepTimerSeconds, parseServingsLine } from './parse.ts';

describe('extractStepTimerSeconds', () => {
  it('"cook for 3 minutes" → 180', () => {
    expect(extractStepTimerSeconds('Cook on a hot pan for 3 minutes until golden')).toBe(180);
  });
  it('"rest 1 hour" → 3600', () => {
    expect(extractStepTimerSeconds('Rest 1 hour before slicing')).toBe(3600);
  });
  it('"10 min" → 600', () => {
    expect(extractStepTimerSeconds('Bake 10 min')).toBe(600);
  });
  it('"30 seconds" → 30', () => {
    expect(extractStepTimerSeconds('Whisk for 30 seconds')).toBe(30);
  });
  it('no duration → undefined', () => {
    expect(extractStepTimerSeconds('Mix the dry ingredients together')).toBeUndefined();
  });
  it('parseSteps populates timerSeconds on timed steps only', () => {
    const steps = parseSteps(['Mix everything', 'Bake for 25 minutes']);
    expect(steps[0]!.timerSeconds).toBeUndefined();
    expect(steps[1]!.timerSeconds).toBe(1500);
  });
});

describe('parseServingsLine', () => {
  it('extracts servings from common metadata lines', () => {
    expect(parseServingsLine('Serves 4')).toBe(4);
    expect(parseServingsLine('Servings: 6')).toBe(6);
    expect(parseServingsLine('Makes 12')).toBe(12);
  });
});

// ─── parseIngredientLine ─────────────────────────────────────────────────────

describe('parseIngredientLine', () => {
  it('parses "200 g flour" → qty=200, unit="g", name="flour"', () => {
    const ing = parseIngredientLine('200 g flour');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBe(200);
    expect(ing!.unit).toBe('g');
    expect(ing!.name).toBe('flour');
  });

  it('parses "½ tsp salt" → qty≈0.5, unit="tsp", name="salt"', () => {
    const ing = parseIngredientLine('½ tsp salt');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBeCloseTo(0.5, 5);
    expect(ing!.unit).toBe('tsp');
    expect(ing!.name).toBe('salt');
  });

  it('parses "2 eggs" (no recognised unit) → qty=2, name="eggs", no unit', () => {
    const ing = parseIngredientLine('2 eggs');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBe(2);
    expect(ing!.name).toBe('eggs');
    expect(ing!.unit).toBeUndefined();
  });

  it('parses "100 ml milk" → qty=100, unit="ml", name="milk"', () => {
    const ing = parseIngredientLine('100 ml milk');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBe(100);
    expect(ing!.unit).toBe('ml');
    expect(ing!.name).toBe('milk');
  });

  it('parses "1 tbsp olive oil" → qty=1, unit="tbsp", name="olive oil"', () => {
    const ing = parseIngredientLine('1 tbsp olive oil');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBe(1);
    expect(ing!.unit).toBe('tbsp');
    expect(ing!.name).toBe('olive oil');
  });

  it('parses "¼ cup sugar" → qty≈0.25, unit="cup", name="sugar"', () => {
    const ing = parseIngredientLine('¼ cup sugar');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBeCloseTo(0.25, 5);
    expect(ing!.unit).toBe('cup');
    expect(ing!.name).toBe('sugar');
  });

  it('parses "1½ cups flour" (mixed number + plural unit)', () => {
    const ing = parseIngredientLine('1½ cups flour');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBeCloseTo(1.5, 5);
    expect(ing!.unit).toBe('cup');
    expect(ing!.name).toBe('flour');
  });

  it('parses fraction "1/2 tsp vanilla" → qty=0.5', () => {
    const ing = parseIngredientLine('1/2 tsp vanilla');
    expect(ing).not.toBeNull();
    expect(ing!.qty).toBeCloseTo(0.5, 5);
    expect(ing!.unit).toBe('tsp');
    expect(ing!.name).toBe('vanilla');
  });

  it('parses ingredient with no quantity → name only', () => {
    const ing = parseIngredientLine('pancetta');
    expect(ing).not.toBeNull();
    expect(ing!.name).toBe('pancetta');
    expect(ing!.qty).toBeUndefined();
    expect(ing!.unit).toBeUndefined();
  });

  it('returns null for empty string', () => {
    expect(parseIngredientLine('')).toBeNull();
    expect(parseIngredientLine('   ')).toBeNull();
  });
});

// ─── parseSteps ──────────────────────────────────────────────────────────────

describe('parseSteps', () => {
  it('parses numbered lines, stripping the number', () => {
    const steps = parseSteps([
      '1. Cook pasta until al dente.',
      '2. Fry the pancetta.',
      '3. Combine all ingredients.',
    ]);
    expect(steps).toHaveLength(3);
    expect(steps[0]!.text).toBe('Cook pasta until al dente.');
    expect(steps[1]!.text).toBe('Fry the pancetta.');
    expect(steps[2]!.text).toBe('Combine all ingredients.');
    expect(steps[0]!.sortOrder).toBe(0);
    expect(steps[2]!.sortOrder).toBe(2);
  });

  it('parses lines with "1)" prefix', () => {
    const steps = parseSteps(['1) Preheat oven.', '2) Mix dough.']);
    expect(steps[0]!.text).toBe('Preheat oven.');
    expect(steps[1]!.text).toBe('Mix dough.');
  });

  it('passes through plain paragraph lines unchanged', () => {
    const steps = parseSteps(['Mix flour and water.', 'Let it rest.']);
    expect(steps[0]!.text).toBe('Mix flour and water.');
  });

  it('skips empty lines', () => {
    const steps = parseSteps(['Step one.', '', 'Step two.']);
    expect(steps).toHaveLength(2);
  });

  it('each step has a unique id', () => {
    const steps = parseSteps(['Do A.', 'Do B.']);
    expect(steps[0]!.id).not.toBe(steps[1]!.id);
  });
});

// ─── parseRecipeText — header-based ──────────────────────────────────────────

describe('parseRecipeText — header-based parsing', () => {
  const CARBONARA = `Spaghetti Carbonara

Ingredients:
200 g spaghetti
100 g pancetta
2 eggs
50 g parmesan

Method:
1. Cook pasta according to package directions.
2. Fry the pancetta until crispy.
3. Mix eggs and parmesan. Combine with hot pasta off the heat.`;

  it('parses title from first line', () => {
    const recipe = parseRecipeText(CARBONARA);
    expect(recipe.title).toBe('Spaghetti Carbonara');
  });

  it('preserves serving metadata when present', () => {
    const recipe = parseRecipeText(`Bean Stew

Serves 4

Ingredients:
2 cans beans

Method:
Simmer for 10 minutes.`);
    expect(recipe.servings).toBe(4);
  });

  it('parses 4 ingredients', () => {
    const recipe = parseRecipeText(CARBONARA);
    expect(recipe.ingredients).toHaveLength(4);
  });

  it('parses 3 steps', () => {
    const recipe = parseRecipeText(CARBONARA);
    expect(recipe.steps).toHaveLength(3);
  });

  it('extracts qty+unit for first ingredient (200 g spaghetti)', () => {
    const recipe = parseRecipeText(CARBONARA);
    const pasta = recipe.ingredients[0]!;
    expect(pasta.qty).toBe(200);
    expect(pasta.unit).toBe('g');
    expect(pasta.name).toBe('spaghetti');
  });

  it('strips numbered prefix from steps', () => {
    const recipe = parseRecipeText(CARBONARA);
    expect(recipe.steps[0]!.text.startsWith('Cook pasta')).toBe(true);
  });
});

describe('parseRecipeText — unicode fraction', () => {
  it('parses "½ tsp salt" in ingredient block', () => {
    const raw = `Salt Recipe

Ingredients:
½ tsp salt

Method:
Add salt to taste.`;
    const recipe = parseRecipeText(raw);
    const salt = recipe.ingredients[0]!;
    expect(salt.qty).toBeCloseTo(0.5, 5);
    expect(salt.unit).toBe('tsp');
    expect(salt.name).toBe('salt');
  });

  it('parses "¾ cup butter" in ingredient block', () => {
    const raw = `Butter Cake

Ingredients:
¾ cup butter

Method:
Cream the butter.`;
    const recipe = parseRecipeText(raw);
    const butter = recipe.ingredients[0]!;
    expect(butter.qty).toBeCloseTo(0.75, 5);
    expect(butter.unit).toBe('cup');
    expect(butter.name).toBe('butter');
  });
});

describe('parseRecipeText — headerless fallback', () => {
  it('uses leading-quantity heuristic when no headers present', () => {
    const raw = `Simple Bread
200 g flour
5 g salt
150 ml water
Bake at 180°C for 30 minutes.`;

    const recipe = parseRecipeText(raw);
    expect(recipe.title).toBe('Simple Bread');
    // leading-qty lines become ingredients
    expect(recipe.ingredients.length).toBeGreaterThanOrEqual(3);
    const names = recipe.ingredients.map((i) => i.name);
    expect(names.some((n) => n.includes('flour'))).toBe(true);
    expect(names.some((n) => n.includes('salt'))).toBe(true);
    expect(names.some((n) => n.includes('water'))).toBe(true);
    // non-qty line becomes a step
    expect(recipe.steps.length).toBeGreaterThanOrEqual(1);
    expect(recipe.steps[0]!.text).toContain('Bake');
  });

  it('opts.title overrides first-line title extraction', () => {
    const raw = `Ignored Title
200 g flour
Mix everything.`;
    const recipe = parseRecipeText(raw, { title: 'My Custom Recipe' });
    expect(recipe.title).toBe('My Custom Recipe');
  });

  it('preserves serving metadata without section headers', () => {
    const raw = `Simple Beans
Serves 3
2 cans beans
400 g tomatoes
Simmer for 15 minutes.`;
    const recipe = parseRecipeText(raw);
    expect(recipe.servings).toBe(3);
    expect(recipe.ingredients).toHaveLength(2);
  });
});

describe('parseRecipeText — recipe shape', () => {
  it('returns a recipe with id, createdAt, updatedAt, rootVersionId', () => {
    const recipe = parseRecipeText('Test\n\nIngredients:\n1 egg\n\nMethod:\nCook it.');
    expect(recipe.id).toBeTruthy();
    expect(recipe.createdAt).toBeGreaterThan(0);
    expect(recipe.updatedAt).toBeGreaterThan(0);
    expect(recipe.rootVersionId).toBeTruthy();
  });

  it('ingredients have sequential sortOrder', () => {
    const raw = `Test

Ingredients:
100 g flour
2 eggs
50 ml milk

Method:
Mix.`;
    const recipe = parseRecipeText(raw);
    expect(recipe.ingredients[0]!.sortOrder).toBe(0);
    expect(recipe.ingredients[1]!.sortOrder).toBe(1);
    expect(recipe.ingredients[2]!.sortOrder).toBe(2);
  });
});

// ─── parseIngredientLine — real-world robustness (v2) ─────────────────────────
describe('parseIngredientLine — robustness', () => {
  it('strips a leading bullet: "- 200 g flour"', () => {
    const ing = parseIngredientLine('- 200 g flour');
    expect(ing?.qty).toBe(200);
    expect(ing?.unit).toBe('g');
    expect(ing?.name).toBe('flour');
  });
  it('strips a "•" bullet', () => {
    expect(parseIngredientLine('• 2 eggs')?.name).toBe('eggs');
  });
  it('drops connecting "of": "1 cup of flour"', () => {
    const ing = parseIngredientLine('1 cup of flour');
    expect(ing?.unit).toBe('cup');
    expect(ing?.name).toBe('flour');
  });
  it('moves a trailing parenthetical into note', () => {
    const ing = parseIngredientLine('1 onion (finely chopped)');
    expect(ing?.name).toBe('onion');
    expect(ing?.note).toBe('finely chopped');
  });
  it('keeps the lower bound of a range: "1-2 cups water"', () => {
    const ing = parseIngredientLine('1-2 cups water');
    expect(ing?.qty).toBe(1);
    expect(ing?.unit).toBe('cup');
    expect(ing?.name).toBe('water');
  });
  it('handles "1 to 2 tsp salt"', () => {
    const ing = parseIngredientLine('1 to 2 tsp salt');
    expect(ing?.qty).toBe(1);
    expect(ing?.unit).toBe('tsp');
    expect(ing?.name).toBe('salt');
  });
  it('parses an unquantified "salt to taste"', () => {
    const ing = parseIngredientLine('salt to taste');
    expect(ing?.name).toBe('salt to taste');
    expect(ing?.qty).toBeUndefined();
  });
});

describe('parseSteps — markers + labels', () => {
  it('strips a bullet from a step', () => {
    expect(parseSteps(['- Preheat the oven.'])[0]!.text).toBe('Preheat the oven.');
  });
  it('strips a "Step 1:" label', () => {
    expect(parseSteps(['Step 1: Mash the bananas.'])[0]!.text).toBe('Mash the bananas.');
  });
  it('splits inline numbered directions into separate steps', () => {
    const steps = parseSteps(['1. Heat oil. 2. Add onion. 3. Simmer for 12 minutes.']);
    expect(steps.map((step) => step.text)).toEqual([
      'Heat oil.',
      'Add onion.',
      'Simmer for 12 minutes.',
    ]);
    expect(steps[2]!.timerSeconds).toBe(720);
  });
});

describe('parseRecipeText — v2 real-world blocks', () => {
  it('skips metadata and group sub-headers in a headered recipe', () => {
    const raw = [
      'Tomato Sauce',
      'Serves 4',
      'Prep time: 10 min',
      'Ingredients:',
      'For the sauce:',
      '- 2 tbsp olive oil',
      '- 1 onion, diced',
      '- 400 g chopped tomatoes',
      'Method:',
      '1. Heat the oil.',
      '2. Soften the onion.',
    ].join('\n');
    const r = parseRecipeText(raw);
    expect(r.title).toBe('Tomato Sauce');
    expect(r.ingredients.map((i) => i.name)).toEqual(['olive oil', 'onion, diced', 'chopped tomatoes']);
    expect(r.ingredients[0]!.unit).toBe('tbsp');
    expect(r.steps).toHaveLength(2);
    expect(r.steps[0]!.text).toBe('Heat the oil.');
  });
  it('classifies bulleted lines as ingredients in a headerless paste', () => {
    const raw = [
      'Quick Salad',
      '- 2 tomatoes',
      '- 1 cucumber',
      'Chop everything and toss with oil.',
    ].join('\n');
    const r = parseRecipeText(raw);
    expect(r.ingredients.map((i) => i.name)).toEqual(['tomatoes', 'cucumber']);
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]!.text).toBe('Chop everything and toss with oil.');
  });
  it('recognises "what you’ll need" and preparation headers', () => {
    const raw = [
      'Lemon Chickpea Bowl',
      'Makes 2 bowls',
      'What you’ll need:',
      '400g chickpeas',
      '1 lemon',
      '2 tbsp tahini',
      'Preparation:',
      '1. Drain the chickpeas.',
      '2. Whisk lemon and tahini for 30 seconds.',
    ].join('\n');
    const r = parseRecipeText(raw);
    expect(r.servings).toBe(2);
    expect(r.ingredients.map((i) => i.name)).toEqual(['chickpeas', 'lemon', 'tahini']);
    expect(r.ingredients[0]!.qty).toBe(400);
    expect(r.ingredients[0]!.unit).toBe('g');
    expect(r.steps).toHaveLength(2);
    expect(r.steps[1]!.timerSeconds).toBe(30);
  });
  it('keeps notes and ranges from real-world ingredient lines', () => {
    const raw = [
      'Traybake',
      'Ingredients:',
      '1-2 tbsp olive oil',
      '1 red onion (thinly sliced)',
      'salt, to taste',
      'Directions:',
      'Toss everything together.',
    ].join('\n');
    const r = parseRecipeText(raw);
    expect(r.ingredients[0]!.qty).toBe(1);
    expect(r.ingredients[0]!.unit).toBe('tbsp');
    expect(r.ingredients[1]!.note).toBe('thinly sliced');
    expect(r.ingredients[2]!.name).toBe('salt, to taste');
  });
});

// ─── parseRecipeText — headerless numbered steps (regression) ────────────────
describe('parseRecipeText — headerless numbered steps go to steps, not ingredients', () => {
  // Reproduces the garbled-remix bug: a pasted recipe with no Ingredients/Method
  // headers and NUMBERED steps mis-filed every step into the ingredient list,
  // then a dairy-free remix swapped "butter"/"milk" inside the step sentences.
  const PASTED = [
    'Pancakes',
    '200 g flour',
    '2 eggs',
    '300 ml milk',
    '1 tbsp butter',
    '1. Beat together egg yolks, milk, butter and vanilla.',
    '2. Fold in the dry with the wet and egg white.',
    '3. At the end whilst the batter is relaxing, add the egg white and fold once or twice.',
  ].join('\n');

  it('numbered steps are parsed as steps', () => {
    const r = parseRecipeText(PASTED);
    expect(r.steps.length).toBe(3);
    expect(r.steps[0]!.text).toContain('Beat together');
    expect(r.steps[1]!.text).toContain('Fold in the dry');
  });

  it('the ingredient list contains only real ingredients (no step sentences)', () => {
    const r = parseRecipeText(PASTED);
    const names = r.ingredients.map((i) => i.name.toLowerCase());
    expect(r.ingredients.length).toBe(4);
    expect(names.some((n) => n.includes('beat together') || n.includes('fold in'))).toBe(false);
    expect(names.some((n) => n.startsWith('.'))).toBe(false);
  });

  it('a real decimal quantity is NOT mistaken for a numbered step', () => {
    const r = parseRecipeText('Cake\n1.5 cups flour\n2 eggs\n1. Mix everything.');
    expect(r.ingredients.some((i) => i.name.toLowerCase().includes('flour'))).toBe(true);
    expect(r.steps.length).toBe(1);
  });
});
