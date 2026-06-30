import { useMemo, useState } from 'react';
import type { Recipe, RecipeVersion } from '../lib/types.ts';

export interface StarterRecipeTemplate {
  id: string;
  title: string;
  time: string;
  mood: string[];
  pantry: string[];
  raw: string;
}

type DiscoverAction = 'save' | 'remix' | 'cook';

interface Suggestion {
  id: string;
  kind: 'saved' | 'starter';
  title: string;
  servings: number;
  time: string;
  pantry: string[];
  matchCount: number;
  score: number;
  recipeId?: string;
  versionId?: string;
  versionCount?: number;
  template?: StarterRecipeTemplate;
}

interface Props {
  recipes: Recipe[];
  versions: RecipeVersion[];
  onCapture: () => void;
  onOpenRecipe: (recipeId: string, versionId?: string) => void;
  onRemixRecipe: (recipeId: string, versionId: string) => void;
  onCookRecipe: (recipeId: string, versionId: string) => void;
  onUseStarter: (template: StarterRecipeTemplate, action: DiscoverAction) => void;
}

export const STARTER_RECIPES: StarterRecipeTemplate[] = [
  {
    id: 'tomato-bean-skillet',
    title: 'Tomato Bean Skillet',
    time: '25 min',
    mood: ['comfort', 'quick', 'use what I have'],
    pantry: ['beans', 'tomatoes', 'garlic', 'onion', 'spinach', 'lemon'],
    raw: `Tomato Bean Skillet

Serves 4

Ingredients:
2 tbsp olive oil
1 onion
3 cloves garlic
2 cans cannellini beans
400 g chopped tomatoes
100 g spinach
1 lemon

Method:
1. Warm the olive oil for 2 minutes.
2. Cook the onion for 8 minutes until soft.
3. Add garlic and stir for 1 minute.
4. Add beans and tomatoes, then simmer for 18 minutes.
5. Fold through spinach for 2 minutes.
6. Finish with lemon juice.`,
  },
  {
    id: 'lemon-chickpea-pasta',
    title: 'Lemon Chickpea Pasta',
    time: '18 min',
    mood: ['quick', 'light'],
    pantry: ['pasta', 'chickpeas', 'lemon', 'garlic', 'parmesan', 'parsley'],
    raw: `Lemon Chickpea Pasta

Serves 2

Ingredients:
180 g pasta
1 can chickpeas
1 lemon
2 cloves garlic
30 g parmesan
2 tbsp olive oil

Method:
1. Cook pasta for 10 minutes.
2. Warm olive oil and garlic for 1 minute.
3. Add chickpeas and cook for 4 minutes.
4. Toss with pasta, lemon juice, and parmesan.`,
  },
  {
    id: 'miso-mushroom-rice-bowl',
    title: 'Miso Mushroom Rice Bowl',
    time: '22 min',
    mood: ['comfort', 'fancy'],
    pantry: ['rice', 'mushrooms', 'miso', 'egg', 'soy sauce', 'spring onion'],
    raw: `Miso Mushroom Rice Bowl

Serves 2

Ingredients:
300 g cooked rice
250 g mushrooms
1 tbsp miso
1 tbsp soy sauce
2 eggs
2 spring onions

Method:
1. Fry mushrooms for 8 minutes.
2. Stir miso and soy sauce with 2 tbsp water.
3. Add sauce to mushrooms and cook for 2 minutes.
4. Fry eggs for 3 minutes.
5. Serve mushrooms and eggs over rice.`,
  },
  {
    id: 'crispy-tortilla-eggs',
    title: 'Crispy Tortilla Eggs',
    time: '12 min',
    mood: ['quick', 'comfort'],
    pantry: ['eggs', 'tortilla', 'cheese', 'hot sauce', 'avocado', 'tomatoes'],
    raw: `Crispy Tortilla Eggs

Serves 1

Ingredients:
1 tortilla
2 eggs
40 g cheese
1 tomato
1 tbsp hot sauce

Method:
1. Toast the tortilla in a pan for 2 minutes.
2. Add eggs and cook for 4 minutes.
3. Scatter cheese over the top and cook for 2 minutes.
4. Finish with tomato and hot sauce.`,
  },
];

function pantryTokens(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[,;\n]+/)
    .flatMap((part) => part.split(/\s+\+\s+|\s+and\s+/))
    .map((part) => part.trim())
    .filter(Boolean);
}

function ingredientNames(version: RecipeVersion | undefined, recipe: Recipe): string[] {
  return (version?.ingredients ?? recipe.ingredients).map((ing) => ing.name.toLowerCase());
}

function latestVersion(recipe: Recipe, versions: RecipeVersion[]): RecipeVersion | undefined {
  return versions
    .filter((version) => version.recipeId === recipe.id)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}

function matchScore(pantry: string[], ingredients: string[], moods: string[], activeMood: string | null) {
  const matches = pantry.filter((item) => ingredients.some((ingredient) => ingredient.includes(item) || item.includes(ingredient)));
  const moodBoost = activeMood && moods.includes(activeMood) ? 2 : 0;
  return {
    matchCount: matches.length,
    score: matches.length * 4 + moodBoost + (pantry.length === 0 ? 1 : 0),
  };
}

export function buildDiscoverSuggestions(
  recipes: Recipe[],
  versions: RecipeVersion[],
  pantryInput: string,
  activeMood: string | null,
  skippedIds: Set<string>,
): Suggestion[] {
  const pantry = pantryTokens(pantryInput);
  const saved = recipes.map((recipe): Suggestion => {
    const version = latestVersion(recipe, versions);
    const ingredients = ingredientNames(version, recipe);
    const { matchCount, score } = matchScore(pantry, ingredients, [], activeMood);
    return {
      id: `saved:${recipe.id}`,
      kind: 'saved',
      title: recipe.title,
      servings: version?.servings ?? recipe.servings,
      time: `${recipe.steps.length || version?.steps.length || 0} steps`,
      pantry: ingredients.slice(0, 8),
      matchCount,
      score: score + 1,
      recipeId: recipe.id,
      versionId: version?.id ?? recipe.rootVersionId,
      versionCount: versions.filter((v) => v.recipeId === recipe.id).length,
    };
  });

  const starters = STARTER_RECIPES.map((template): Suggestion => {
    const { matchCount, score } = matchScore(pantry, template.pantry, template.mood, activeMood);
    return {
      id: `starter:${template.id}`,
      kind: 'starter',
      title: template.title,
      servings: Number(template.raw.match(/Serves\s+(\d+)/i)?.[1] ?? 2),
      time: template.time,
      pantry: template.pantry,
      matchCount,
      score,
      template,
    };
  });

  return [...saved, ...starters]
    .filter((suggestion) => !skippedIds.has(suggestion.id))
    .sort((a, b) => b.score - a.score || b.matchCount - a.matchCount || a.title.localeCompare(b.title));
}

const MOODS = ['comfort', 'quick', 'light', 'fancy', 'use what I have'];

export function Discover({
  recipes,
  versions,
  onCapture,
  onOpenRecipe,
  onRemixRecipe,
  onCookRecipe,
  onUseStarter,
}: Props) {
  const [pantryInput, setPantryInput] = useState('');
  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [skippedIds, setSkippedIds] = useState<Set<string>>(new Set());

  const suggestions = useMemo(
    () => buildDiscoverSuggestions(recipes, versions, pantryInput, activeMood, skippedIds),
    [recipes, versions, pantryInput, activeMood, skippedIds],
  );
  const active = suggestions[0] ?? null;

  function resetSkips() {
    setSkippedIds(new Set());
  }

  function skip() {
    if (!active) return;
    setSkippedIds((prev) => new Set(prev).add(active.id));
  }

  function act(action: DiscoverAction) {
    if (!active) return;
    if (active.kind === 'starter' && active.template) {
      onUseStarter(active.template, action);
      return;
    }
    if (!active.recipeId || !active.versionId) return;
    if (action === 'remix') onRemixRecipe(active.recipeId, active.versionId);
    else if (action === 'cook') onCookRecipe(active.recipeId, active.versionId);
    else onOpenRecipe(active.recipeId, active.versionId);
  }

  return (
    <div className="discover-screen">
      <div className="discover-top">
        <header className="discover-header">
          <span className="discover-wordmark">palate.</span>
          <button type="button" className="discover-add-btn" onClick={onCapture}>
            Add recipe
          </button>
        </header>

        <section className="discover-pantry" aria-label="Pantry matcher">
          <label className="discover-label" htmlFor="discover-pantry">
            What do you fancy?
          </label>
          <input
            id="discover-pantry"
            className="discover-input"
            value={pantryInput}
            onChange={(event) => {
              setPantryInput(event.currentTarget.value);
              resetSkips();
            }}
            placeholder="beans, tomatoes, rice"
          />
          <div className="discover-moods" aria-label="Mood">
            {MOODS.map((mood) => (
              <button
                key={mood}
                type="button"
                className={`discover-mood${activeMood === mood ? ' active' : ''}`}
                onClick={() => {
                  setActiveMood((current) => current === mood ? null : mood);
                  resetSkips();
                }}
              >
                {mood}
              </button>
            ))}
          </div>
        </section>
      </div>

      {active ? (
        <section className="discover-card" aria-label="Recipe suggestion">
          <div className="discover-card-top">
            <span className="discover-match">
              {active.matchCount > 0 ? `${active.matchCount} match${active.matchCount === 1 ? '' : 'es'}` : active.kind === 'saved' ? 'saved' : 'new'}
            </span>
            <span className="discover-card-kind">{active.kind === 'saved' ? `${active.versionCount ?? 1} version${active.versionCount === 1 ? '' : 's'}` : active.time}</span>
          </div>
          <h3 className="discover-card-title">{active.title}</h3>
          <p className="discover-card-meta">serves {active.servings} / {active.time}</p>
          <div className="discover-ingredients" aria-label="Ingredients">
            {active.pantry.slice(0, 7).map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        </section>
      ) : (
        <section className="discover-empty">
          <h3>No more matches.</h3>
          <button type="button" className="discover-secondary-btn" onClick={resetSkips}>
            Start over
          </button>
        </section>
      )}

      {active && (
        <div className="discover-actions">
          <button type="button" className="discover-action-btn discover-action-btn--skip" onClick={skip} aria-label="Skip recipe" title="Skip">
            <span className="discover-action-mark" aria-hidden="true">skip</span>
            <span className="discover-action-label">Skip</span>
          </button>
          <button type="button" className="discover-action-btn discover-action-btn--remix" onClick={() => act('remix')} aria-label="Remix recipe" title="Remix">
            <span className="discover-action-mark" aria-hidden="true">remix</span>
            <span className="discover-action-label">Remix</span>
          </button>
          <button type="button" className="discover-action-btn discover-action-btn--save" onClick={() => act('save')} aria-label={active.kind === 'saved' ? 'Open recipe' : 'Save recipe'} title={active.kind === 'saved' ? 'Open' : 'Save'}>
            <span className="discover-action-mark" aria-hidden="true">{active.kind === 'saved' ? 'open' : 'save'}</span>
            <span className="discover-action-label">{active.kind === 'saved' ? 'Open' : 'Save'}</span>
          </button>
          <button type="button" className="discover-action-btn discover-action-btn--cook" onClick={() => act('cook')} aria-label="Cook recipe" title="Cook">
            <span className="discover-action-mark" aria-hidden="true">cook</span>
            <span className="discover-action-label">Cook</span>
          </button>
        </div>
      )}
    </div>
  );
}
