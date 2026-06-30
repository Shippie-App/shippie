// palate. — RecipeView screen (Remix Studio)
// Editorial + Workbench blend: a calm magazine layout (Playfair title, airy
// serif ingredient/step lists, generous padding) with a dark remix control
// strip pinned near the top and a clean "What changed" card. Preserves every
// capability: version switch, restore, cook, shopping list, add-to-plan,
// publish, remix (via the real tongue logo — never an emoji), and cook notes.

import React, { useEffect, useMemo, useState, Fragment } from 'react';
import type { Recipe, RecipeVersion, CookNote } from '../lib/types.ts';
import type { RecipeDiff, Constraint } from '../lib/recipe-types.ts';
import { restoreVersion, versionChain } from '../lib/lineage.ts';
import { TongueButton } from '../components/TongueButton.tsx';
import { PublishSheet } from '../components/PublishSheet.tsx';
import { assetUrl } from '../lib/asset-url.ts';
import type { PublishedRecipe } from '../lib/publish.ts';

// ── Pure helpers (exported for unit tests) ────────────────────────────────────

/**
 * Retrieve the diff associated with `toId` in the version list.
 *
 * When `fromId === toId`, returns an empty diff.
 * When `toId` is not found, returns an empty diff.
 * When `toId.parentVersionId === fromId`, returns the stored diff directly
 * (it was computed from parent→applied state at version creation time).
 * In all other cases returns the stored diff on `toId` as the best
 * approximation without recomputing from raw ingredients.
 */
export function selectDiff(
  versions: RecipeVersion[],
  fromId: string,
  toId: string,
): RecipeDiff {
  const empty: RecipeDiff = {
    ingredientsAdded: [],
    ingredientsRemoved: [],
    ingredientsChanged: [],
    stepsChanged: [],
  };

  if (fromId === toId) return empty;

  const target = versions.find((v) => v.id === toId);
  if (!target) return empty;

  return target.diff;
}

function normName(s: string): string {
  return s.trim().toLowerCase();
}

/**
 * Build inline "was X" annotations for the ingredient list, keyed by
 * normalized ingredient name.
 *
 * - same-name quantity changes → "was {from}"  (e.g. flour: was 200 g)
 * - name swaps are paired positionally added[i] ↔ removed[i] → "was {removed}"
 *   (e.g. oat milk · was milk) — matches the curated showcase recipes.
 * - any added ingredient without a removed counterpart → "new"
 */
export function buildSwapAnnotations(diff: RecipeDiff): Record<string, string> {
  const ann: Record<string, string> = {};
  for (const ch of diff.ingredientsChanged) {
    if (ch.from) ann[normName(ch.name)] = `was ${ch.from}`;
  }
  const pairs = Math.min(diff.ingredientsAdded.length, diff.ingredientsRemoved.length);
  for (let i = 0; i < pairs; i++) {
    ann[normName(diff.ingredientsAdded[i]!)] = `was ${diff.ingredientsRemoved[i]}`;
  }
  for (let i = pairs; i < diff.ingredientsAdded.length; i++) {
    ann[normName(diff.ingredientsAdded[i]!)] = 'new';
  }
  return ann;
}

// ── Screen ────────────────────────────────────────────────────────────────────

interface Props {
  recipe: Recipe;
  versions: RecipeVersion[];
  initialVersionId?: string;
  onRemix: (recipeId: string, versionId: string) => void;
  onBack: () => void;
  onBroadcastShoppingList: (version: RecipeVersion) => void;
  /** Called with the newly created restore-version; caller persists it. */
  onRestoreVersion?: (newVersion: RecipeVersion) => void;
  /** Navigate to cook mode for the active version. */
  onCook?: (versionId: string) => void;
  /** All cook notes (filtered to this recipe inside). */
  cookNotes?: CookNote[];
  /** Called when user submits a new note from this screen. */
  onAddCookNote?: (body: string, versionId?: string, rating?: number) => void;
  shoppingChecked?: Record<string, boolean>;
  onToggleShoppingItem?: (key: string, checked: boolean) => void;
  onAddRecipeToPlan?: (recipeId: string, versionId: string) => void;
  /** Build the exact sanitized publish payload for a version + opt-in note ids. */
  buildPublishPreview?: (versionId: string, includeNoteIds: string[]) => PublishedRecipe;
  /** Ship the previewed payload via the resolved publish transport. */
  onPublish?: (published: PublishedRecipe) => Promise<{ ok: boolean; location: 'local' | 'server' }>;
}

// Suggested remix angles that supplement whatever the active version already is.
const SUGGESTED_ANGLES = ['dairy-free', 'vegan', 'higher protein', 'quick'];

export function RecipeView({
  recipe,
  versions,
  initialVersionId,
  onRemix,
  onBack,
  onBroadcastShoppingList,
  onRestoreVersion,
  onCook,
  cookNotes,
  onAddCookNote,
  shoppingChecked = {},
  onToggleShoppingItem,
  onAddRecipeToPlan,
  buildPublishPreview,
  onPublish,
}: Props) {
  const recipeVersions = versions
    .filter((v) => v.recipeId === recipe.id)
    .sort((a, b) => a.createdAt - b.createdAt);

  const initialActiveVersionId =
    initialVersionId && recipeVersions.some((v) => v.id === initialVersionId)
      ? initialVersionId
      : recipeVersions.length > 0
        ? recipeVersions[recipeVersions.length - 1]!.id
        : recipe.rootVersionId;

  const [activeVersionId, setActiveVersionId] = useState<string>(initialActiveVersionId);
  const [noteBody, setNoteBody] = useState('');
  const [noteRating, setNoteRating] = useState<number | undefined>(undefined);
  const [shoppingOpen, setShoppingOpen] = useState(false);
  const [shoppingNotice, setShoppingNotice] = useState('');
  const [planNotice, setPlanNotice] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  // Live remix-angle chips in the control strip (visual intent; the full
  // remix studio is where the chosen constraints are actually applied).
  const [pickedAngles, setPickedAngles] = useState<Set<string>>(new Set());

  const activeVersion = recipeVersions.find((v) => v.id === activeVersionId);

  // Seed the picked chips from the active version's real constraints whenever
  // the active version changes, so the strip reflects what you're looking at.
  const activeConstraintLabels = useMemo(
    () => (activeVersion?.constraints ?? []).map((c: Constraint) => String(c.value)),
    [activeVersion],
  );
  useEffect(() => {
    setPickedAngles(new Set(activeConstraintLabels));
  }, [activeVersionId, activeConstraintLabels]);

  const chipLabels = useMemo(() => {
    const set = new Set<string>(activeConstraintLabels);
    for (const a of SUGGESTED_ANGLES) set.add(a);
    return Array.from(set);
  }, [activeConstraintLabels]);

  const diff =
    activeVersion && activeVersion.parentVersionId
      ? selectDiff(recipeVersions, activeVersion.parentVersionId, activeVersionId)
      : null;

  const hasDiff =
    diff &&
    (diff.ingredientsAdded.length > 0 ||
      diff.ingredientsRemoved.length > 0 ||
      diff.ingredientsChanged.length > 0 ||
      diff.stepsChanged.length > 0);

  const ingredients = activeVersion?.ingredients ?? recipe.ingredients;
  const steps = activeVersion?.steps ?? recipe.steps;
  const uncheckedShoppingCount = ingredients.filter((ingredient) => !shoppingChecked[shoppingKey(ingredient.id)]).length;
  const swapAnnotations = useMemo(
    () => (diff ? buildSwapAnnotations(diff) : {}),
    [diff],
  );

  // Lineage chain (root → current, inclusive) plus any branched siblings so
  // every version stays switchable.
  const chain = versionChain(recipeVersions, activeVersionId);
  const chainIds = new Set(chain.map((v) => v.id));
  const otherVersions = recipeVersions.filter((v) => !chainIds.has(v.id));
  const tipId = recipeVersions[recipeVersions.length - 1]?.id;

  // Notes for this recipe, newest first
  const recipeNotes = (cookNotes ?? [])
    .filter((n) => n.recipeId === recipe.id)
    .sort((a, b) => b.createdAt - a.createdAt);

  function toggleAngle(label: string) {
    setPickedAngles((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  function handleRestore(versionId: string) {
    if (!onRestoreVersion) return;
    const result = restoreVersion(recipe, recipeVersions, versionId);
    if (!result.ok) return; // version no longer available — degrade gracefully, never crash
    onRestoreVersion(result.version);
    setActiveVersionId(result.version.id);
  }

  function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    const body = noteBody.trim();
    if (!body || !onAddCookNote) return;
    onAddCookNote(body, activeVersionId, noteRating);
    setNoteBody('');
    setNoteRating(undefined);
  }

  function shoppingKey(ingredientId: string) {
    return `${activeVersionId}:${ingredientId}`;
  }

  function handleShoppingList() {
    if (!activeVersion) return;
    setShoppingOpen(true);
    setShoppingNotice(`Shared ${ingredients.length} items.`);
    window.setTimeout(() => setShoppingNotice(''), 1800);
    onBroadcastShoppingList(activeVersion);
  }

  function handleAddToPlan() {
    if (!onAddRecipeToPlan) return;
    onAddRecipeToPlan(recipe.id, activeVersionId);
    setPlanNotice('Added to today.');
    window.setTimeout(() => setPlanNotice(''), 1800);
  }

  function fmtTimer(seconds: number): string {
    return seconds >= 60 ? `${Math.round(seconds / 60)} min` : `${seconds} s`;
  }

  return (
    <div className="recipe-view-screen">
      <div className="recipe-view-header">
        <button type="button" className="recipe-back-btn" onClick={onBack}>
          ← back
        </button>
        <span className="recipe-eyebrow">Remix studio</span>
        <h2 className="recipe-title">{recipe.title}</h2>
      </div>

      {/* Remix control strip — the centrepiece. Remixing is the #1 action. */}
      <div className="remix-control">
        <div className="remix-control-top">
          <span className="remix-control-title">Remix the recipe</span>
          <img
            className="remix-control-mark"
            src={assetUrl('brand/palate-logo.png')}
            alt=""
            aria-hidden="true"
          />
        </div>
        <div className="remix-control-chips" role="group" aria-label="Remix angles">
          {chipLabels.map((label) => {
            const on = pickedAngles.has(label);
            return (
              <button
                key={label}
                type="button"
                className={`remix-chip${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => toggleAngle(label)}
              >
                {label}
              </button>
            );
          })}
          <button
            type="button"
            className="remix-chip remix-chip--add"
            onClick={() => onRemix(recipe.id, activeVersionId)}
          >
            + add
          </button>
        </div>
        <TongueButton
          onClick={() => onRemix(recipe.id, activeVersionId)}
          spinning={false}
          label="Remix this recipe"
          ariaLabel="Remix this recipe"
          size={22}
        />
      </div>

      {/* Secondary actions — preserved capabilities, quiet ghost pills */}
      <div className="recipe-actions">
        {activeVersion && (
          <button type="button" className="recipe-action-btn" onClick={handleShoppingList}>
            {shoppingOpen ? `${uncheckedShoppingCount} left` : 'shopping list'}
          </button>
        )}
        {onCook && (
          <button
            type="button"
            className="recipe-action-btn"
            onClick={() => onCook(activeVersionId)}
          >
            cook
          </button>
        )}
        {onAddRecipeToPlan && (
          <button type="button" className="recipe-action-btn" onClick={handleAddToPlan}>
            {planNotice || 'add to plan'}
          </button>
        )}
        {buildPublishPreview && onPublish && activeVersion && (
          <button
            type="button"
            className="recipe-action-btn"
            onClick={() => setPublishOpen(true)}
          >
            publish
          </button>
        )}
      </div>

      {/* Lineage row — Original → … → current; every pill switches version */}
      {chain.length > 0 && (
        <div className="recipe-lineage">
          {chain.map((v, i) => (
            <Fragment key={v.id}>
              {i > 0 && <span className="lineage-arrow" aria-hidden="true">→</span>}
              <button
                type="button"
                className={`lineage-pill${v.id === activeVersionId ? ' current' : ''}`}
                aria-current={v.id === activeVersionId ? 'true' : undefined}
                onClick={() => setActiveVersionId(v.id)}
              >
                {v.label}
              </button>
            </Fragment>
          ))}
          {otherVersions.length > 0 && (
            <>
              <span className="lineage-sep">also</span>
              {otherVersions.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  className={`lineage-pill${v.id === activeVersionId ? ' current' : ''}`}
                  onClick={() => setActiveVersionId(v.id)}
                >
                  {v.label}
                </button>
              ))}
            </>
          )}
          {onRestoreVersion && activeVersion && tipId && activeVersionId !== tipId && (
            <button
              type="button"
              className="recipe-restore-btn"
              onClick={() => handleRestore(activeVersionId)}
            >
              restore this version
            </button>
          )}
        </div>
      )}

      {/* Version rationale — the editorial "why" voice */}
      {activeVersion && activeVersion.rationale && activeVersion.parentVersionId && (
        <p className="version-rationale">{activeVersion.rationale}</p>
      )}

      {/* What changed — clean bordered card, replaces the old diff oval */}
      {hasDiff && diff && (
        <div className="whatchanged" aria-label="What changed">
          <div className="whatchanged-head">What changed</div>
          {diff.ingredientsAdded.length > 0 && (
            <div className="whatchanged-row">
              <span className="wc-sym wc-add">+</span>
              <span className="wc-add">{diff.ingredientsAdded.join(', ')}</span>
            </div>
          )}
          {diff.ingredientsRemoved.length > 0 && (
            <div className="whatchanged-row">
              <span className="wc-sym wc-rem">−</span>
              <span className="wc-rem">{diff.ingredientsRemoved.join(', ')}</span>
            </div>
          )}
          {diff.ingredientsChanged.length > 0 && (
            <div className="whatchanged-row">
              <span className="wc-sym wc-adj">±</span>
              <span className="wc-adj">
                {diff.ingredientsChanged
                  .map((c) => `${c.name} ${c.from} → ${c.to}`)
                  .join(', ')}
              </span>
            </div>
          )}
          {diff.stepsChanged.length > 0 && (
            <div className="whatchanged-row">
              <span className="wc-sym wc-adj">±</span>
              <span className="wc-adj">
                {diff.stepsChanged.length} step{diff.stepsChanged.length > 1 ? 's' : ''} adjusted
              </span>
            </div>
          )}
        </div>
      )}

      {/* Ingredients */}
      <section className="recipe-section">
        <h3 className="recipe-section-heading">Ingredients</h3>
        {ingredients.length === 0 ? (
          <p className="recipe-empty-list">no ingredients recorded</p>
        ) : (
          <ul className="ingredient-list">
            {ingredients.map((ing) => {
              const qtyLabel = [
                ing.qty != null ? String(ing.qty) : '',
                ing.unit ? ing.unit : '',
              ]
                .join(' ')
                .trim();
              const swap = swapAnnotations[normName(ing.name)];
              return (
                <li key={ing.id} className="ingredient-item">
                  <span className="ing-qty">{qtyLabel}</span>
                  <span className="ing-name">
                    {ing.name}
                    {ing.note && <span className="ing-note"> ({ing.note})</span>}
                    {swap && <span className="ing-swap"> · {swap}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {shoppingOpen && ingredients.length > 0 && (
        <section className="recipe-section recipe-shopping-panel" aria-label="Recipe shopping list">
          <div className="recipe-shopping-panel-head">
            <h3 className="recipe-section-heading">Shopping list</h3>
            <span className="recipe-shopping-count">{uncheckedShoppingCount} to buy</span>
            {shoppingNotice && <span className="recipe-shopping-toast">{shoppingNotice}</span>}
          </div>
          <ul className="recipe-shopping-list">
            {ingredients.map((ing) => {
              const key = shoppingKey(ing.id);
              const checked = Boolean(shoppingChecked[key]);
              return (
                <li key={key} className={`recipe-shopping-item${checked ? ' is-checked' : ''}`}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => onToggleShoppingItem?.(key, event.currentTarget.checked)}
                    />
                    <span className="recipe-shopping-item-main">
                      <span className="recipe-shopping-item-name">{ing.name}</span>
                      <span className="recipe-shopping-item-qty">
                        {ing.qty != null ? ing.qty : ''}
                        {ing.unit ? ` ${ing.unit}` : ''}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Steps */}
      <section className="recipe-section">
        <h3 className="recipe-section-heading">Method</h3>
        {steps.length === 0 ? (
          <p className="recipe-empty-list">no steps recorded</p>
        ) : (
          <ol className="steps-list">
            {steps.map((step, i) => (
              <li key={step.id} className="step-item">
                <span className="step-num">{i + 1}</span>
                <div className="step-body">
                  <span className="step-text">{step.text}</span>
                  {step.timerSeconds != null && (
                    <span className="step-timer">{fmtTimer(step.timerSeconds)} ▷</span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Cook notes — shown when callback is wired */}
      {onAddCookNote && (
        <section className="recipe-section">
          <h3 className="recipe-section-heading">Cook notes</h3>

          {/* Existing notes */}
          {recipeNotes.length === 0 ? (
            <p className="recipe-empty-list" style={{ marginBottom: 12 }}>no notes yet</p>
          ) : (
            <ul className="cook-notes-list">
              {recipeNotes.map((n) => (
                <li key={n.id} className="cook-note-item">
                  {n.rating != null && (
                    <span className="cook-note-stars">
                      {'★'.repeat(n.rating)}{'☆'.repeat(5 - n.rating)}
                    </span>
                  )}
                  {n.body}
                  <span className="cook-note-date">
                    {new Date(n.createdAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Add note form */}
          <form className="cook-note-form" onSubmit={handleAddNote}>
            <textarea
              className="cook-note-textarea"
              placeholder="How did it go? Any tweaks?"
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
            />
            <div className="cook-note-row">
              <select
                className="cook-note-rating"
                value={noteRating ?? ''}
                onChange={(e) => setNoteRating(e.target.value ? Number(e.target.value) : undefined)}
              >
                <option value="">rating (optional)</option>
                {[1, 2, 3, 4, 5].map((r) => (
                  <option key={r} value={r}>{r} ★</option>
                ))}
              </select>
              <button type="submit" className="cook-note-save" disabled={!noteBody.trim()}>
                save note
              </button>
            </div>
          </form>
        </section>
      )}

      {publishOpen && buildPublishPreview && onPublish && (
        <PublishSheet
          recipeTitle={recipe.title}
          candidateNotes={recipeNotes.map((n) => ({ id: n.id, body: n.body, rating: n.rating }))}
          buildPreview={(includeNoteIds) => buildPublishPreview(activeVersionId, includeNoteIds)}
          onConfirm={onPublish}
          onClose={() => setPublishOpen(false)}
        />
      )}
    </div>
  );
}
