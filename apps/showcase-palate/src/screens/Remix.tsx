// palate. — Remix screen
// Apply constraints to a recipe version and save a new version.
// Supports both deterministic (offline) and AI-powered (edge) remixing.

import React, { useState } from 'react';
import { TongueButton } from '../components/TongueButton.tsx';
import { applyConstraints } from '../lib/remix-engine.ts';
import { diffRecipe } from '../lib/diff.ts';
import { addVersion } from '../lib/lineage.ts';
import { remixWithFallback } from '../lib/remix-ai.ts';
import { profileToConstraints } from './Profile.tsx';
import { noteGracefulDegrade } from '@shippie/sdk/wrapper';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import type { Recipe, RecipeVersion } from '../lib/types.ts';
import type { Constraint, RecipeDiff, Ingredient, Step, TasteProfile, Mood } from '../lib/recipe-types.ts';

// ── Pure helpers (exported for unit tests) ────────────────────────────────────

export interface RemixPreview {
  ingredients: Ingredient[];
  steps: Step[];
  rationale: string;
  diff: RecipeDiff;
}

/**
 * Apply constraints to a recipe and produce a preview of the remixed result.
 * Uses the deterministic remix engine (offline, no AI).
 * Diff is computed against the recipe's original ingredients/steps.
 */
export function buildRemixPreview(
  recipe: Recipe,
  constraints: Constraint[],
): RemixPreview {
  const { ingredients, steps, rationale } = applyConstraints(recipe, constraints);
  const diff = diffRecipe(
    { ingredients: recipe.ingredients, steps: recipe.steps },
    { ingredients, steps },
  );
  return { ingredients, steps, rationale, diff };
}

/**
 * Return a human-readable label for a remix source.
 * Pure — suitable for unit tests.
 */
export function remixSourceLabel(source: 'ai' | 'deterministic'): string {
  return source === 'ai' ? 'AI' : 'Local';
}

// ── Mood chips ────────────────────────────────────────────────────────────────

const MOOD_OPTIONS: { label: string; mood: Mood }[] = [
  { label: 'comfort', mood: 'comfort' },
  { label: 'light', mood: 'light' },
  { label: 'quick', mood: 'quick' },
  { label: 'fancy', mood: 'fancy' },
  { label: 'use what I have', mood: 'use-what-i-have' },
];

// ── Constraint builder UI helpers ─────────────────────────────────────────────

const PRESET_CONSTRAINTS: { label: string; constraint: Constraint }[] = [
  { label: 'dairy-free', constraint: { kind: 'diet', value: 'dairy-free' } },
  { label: 'gluten-free', constraint: { kind: 'diet', value: 'gluten-free' } },
  { label: 'vegan', constraint: { kind: 'diet', value: 'vegan' } },
  { label: 'egg-free', constraint: { kind: 'allergy', value: 'egg' } },
  { label: 'metric', constraint: { kind: 'unit-system', value: 'metric' } },
  { label: 'imperial', constraint: { kind: 'unit-system', value: 'imperial' } },
];

// ── Screen ────────────────────────────────────────────────────────────────────

interface Props {
  recipe: Recipe;
  baseVersion: RecipeVersion;
  allVersions: RecipeVersion[];
  shippie: Pick<ShippieIframeSdk, 'ai'>;
  tasteProfile?: TasteProfile;
  onOpenProfile?: () => void;
  onSave: (newVersion: RecipeVersion) => void;
  onBack: () => void;
}

export function Remix({ recipe, baseVersion, allVersions, shippie, tasteProfile, onOpenProfile, onSave, onBack }: Props) {
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [mood, setMoodState] = useState<Mood | null>(null);
  const [servings, setServings] = useState<string>(String(baseVersion.servings));
  const [preview, setPreview] = useState<RemixPreview | null>(null);
  const [label, setLabel] = useState('');
  const [askChef, setAskChef] = useState(false);
  const [chefInstruction, setChefInstruction] = useState('');
  const [chefLoading, setChefLoading] = useState(false);
  const [previewSource, setPreviewSource] = useState<'ai' | 'deterministic' | null>(null);

  // Build the effective recipe from the base version's state
  const baseRecipe: Recipe = {
    ...recipe,
    ingredients: baseVersion.ingredients,
    steps: baseVersion.steps,
    servings: baseVersion.servings,
  };

  function buildEffectiveConstraints(): Constraint[] {
    const effectiveConstraints: Constraint[] = [...constraints];
    const parsed = Number(servings);
    if (!isNaN(parsed) && parsed > 0 && parsed !== baseVersion.servings) {
      effectiveConstraints.push({ kind: 'servings', value: parsed });
    }
    return effectiveConstraints;
  }

  function togglePreset(constraint: Constraint) {
    setConstraints((prev) => {
      const exists = prev.some(
        (c) => c.kind === constraint.kind && c.value === constraint.value,
      );
      const next = exists
        ? prev.filter((c) => !(c.kind === constraint.kind && c.value === constraint.value))
        : [...prev, constraint];
      setPreview(null);
      setPreviewSource(null);
      return next;
    });
  }

  /** Single-select mood: replaces any existing {kind:'mood'} constraint.
   *  Tapping the active mood clears it. Does NOT reuse togglePreset to
   *  avoid stacking contradictory mood constraints. */
  function setMood(m: Mood | null) {
    setMoodState(m);
    setConstraints((prev) => {
      const withoutMood = prev.filter((c) => c.kind !== 'mood');
      setPreview(null);
      setPreviewSource(null);
      if (m === null) return withoutMood;
      return [...withoutMood, { kind: 'mood', value: m }];
    });
  }

  function handleUseMyProfile() {
    if (!tasteProfile) return;
    const profileConstraints = profileToConstraints(tasteProfile);
    setConstraints(profileConstraints);
    if (tasteProfile.defaultServings > 0) {
      setServings(String(tasteProfile.defaultServings));
    }
    setPreview(null);
    setPreviewSource(null);
  }

  async function handlePreview() {
    const effectiveConstraints = buildEffectiveConstraints();
    if (!askChef) {
      // Deterministic path (sync)
      if (effectiveConstraints.length === 0) return;
      const det = buildRemixPreview(baseRecipe, effectiveConstraints);
      setPreview(det);
      setPreviewSource('deterministic');
      return;
    }

    // AI path (async)
    setChefLoading(true);
    setPreview(null);
    setPreviewSource(null);
    try {
      const result = await remixWithFallback(
        shippie,
        baseRecipe,
        effectiveConstraints,
        tasteProfile ? {
          diet: tasteProfile.diet,
          allergies: tasteProfile.allergies,
          skill: tasteProfile.skill,
          cuisinesLoved: tasteProfile.cuisinesLoved,
          budget: tasteProfile.budget,
        } : undefined,
        chefInstruction,
      );

      if (result.source === 'deterministic') {
        noteGracefulDegrade('shippie-ai');
      }

      const diff = diffRecipe(
        { ingredients: baseRecipe.ingredients, steps: baseRecipe.steps },
        { ingredients: result.ingredients, steps: result.steps },
      );
      setPreview({ ingredients: result.ingredients, steps: result.steps, rationale: result.rationale, diff });
      setPreviewSource(result.source);
    } catch {
      noteGracefulDegrade('shippie-ai');
      const det = buildRemixPreview(baseRecipe, effectiveConstraints);
      setPreview(det);
      setPreviewSource('deterministic');
    } finally {
      setChefLoading(false);
    }
  }

  function handleSave() {
    if (!preview) return;
    const effectiveConstraints = buildEffectiveConstraints();
    const source: RecipeVersion['source'] = previewSource === 'ai' ? 'ai' : 'deterministic';
    const newVersion = addVersion(allVersions, baseVersion, {
      ingredients: preview.ingredients,
      steps: preview.steps,
      servings: preview.ingredients.length > 0 ? (Number(servings) || baseVersion.servings) : baseVersion.servings,
      constraints: effectiveConstraints,
      rationale: preview.rationale,
      source,
      label: label.trim() || preview.rationale,
    });
    onSave(newVersion);
  }

  const isActive = (c: Constraint) =>
    constraints.some((x) => x.kind === c.kind && x.value === c.value);

  return (
    <div className="remix-screen">
      <div className="remix-header">
        <button type="button" className="remix-back-btn" onClick={onBack}>
          ← back
        </button>
        <h2 className="remix-title">remix: {recipe.title}</h2>
      </div>

      <p className="remix-base-label">
        based on: <em>{baseVersion.label}</em>
      </p>

      {/* Profile quick-apply */}
      {tasteProfile && (tasteProfile.diet.length > 0 || tasteProfile.allergies.length > 0) && (
        <div className="remix-profile-bar">
          <button type="button" className="remix-profile-btn" onClick={handleUseMyProfile}>
            use my profile
          </button>
          {onOpenProfile && (
            <button type="button" className="remix-profile-edit-btn" onClick={onOpenProfile}>
              edit profile →
            </button>
          )}
        </div>
      )}
      {(!tasteProfile || (tasteProfile.diet.length === 0 && tasteProfile.allergies.length === 0)) && onOpenProfile && (
        <div className="remix-profile-bar">
          <button type="button" className="remix-profile-edit-btn" onClick={onOpenProfile}>
            set up my profile →
          </button>
        </div>
      )}

      {/* Mood chips */}
      <section className="remix-section">
        <h3 className="remix-section-heading">mood</h3>
        <div className="remix-presets">
          {MOOD_OPTIONS.map(({ label: lbl, mood: m }) => (
            <button
              key={m}
              type="button"
              className={`remix-preset-btn${mood === m ? ' active' : ''}`}
              onClick={() => setMood(mood === m ? null : m)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </section>

      {/* Constraint toggles */}
      <section className="remix-section">
        <h3 className="remix-section-heading">constraints</h3>
        <div className="remix-presets">
          {PRESET_CONSTRAINTS.map(({ label: lbl, constraint }) => (
            <button
              key={`${constraint.kind}-${constraint.value}`}
              type="button"
              className={`remix-preset-btn${isActive(constraint) ? ' active' : ''}`}
              onClick={() => togglePreset(constraint)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </section>

      {/* Servings */}
      <section className="remix-section">
        <h3 className="remix-section-heading">servings</h3>
        <input
          className="remix-servings-input"
          type="number"
          min={1}
          value={servings}
          onChange={(e) => { setServings(e.target.value); setPreview(null); setPreviewSource(null); }}
        />
      </section>

      {/* Label */}
      <section className="remix-section">
        <h3 className="remix-section-heading">version label <span className="remix-optional">(optional)</span></h3>
        <input
          className="remix-label-input"
          type="text"
          placeholder="e.g. Dairy-free for Tuesdays"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </section>

      {/* Ask the chef toggle */}
      <section className="remix-section remix-chef-section">
        <button
          type="button"
          className={`remix-chef-toggle${askChef ? ' active' : ''}`}
          aria-pressed={askChef}
          onClick={() => { setAskChef((v) => !v); setPreview(null); setPreviewSource(null); }}
        >
          <span className="remix-chef-label">Ask the Chef</span>
          <span className="remix-chef-status">{askChef ? 'on' : 'optional'}</span>
        </button>
        {askChef && (
          <>
            <textarea
              className="remix-chef-instruction"
              value={chefInstruction}
              onChange={(e) => { setChefInstruction(e.target.value); setPreview(null); setPreviewSource(null); }}
              placeholder="e.g. make it brighter, use pantry staples, keep it weeknight-friendly"
              rows={3}
            />
            <p className="remix-chef-disclosure">
              Sends this recipe, your constraints, and this short instruction to Shippie AI. Cook notes stay on device.
            </p>
          </>
        )}
      </section>

      <TongueButton
        onClick={() => { void handlePreview(); }}
        spinning={chefLoading}
        label={chefLoading ? 'asking the chef…' : askChef ? 'ask the chef' : 'preview changes'}
        disabled={chefLoading}
      />

      {/* Preview */}
      {preview && (
        <div className="remix-preview">
          {previewSource !== null && (
            <span className={`remix-source-badge remix-source-badge--${previewSource}`}>
              {remixSourceLabel(previewSource)}
            </span>
          )}

          {/* Transformation summary — the precise "what changed" at a glance. */}
          <div className="remix-transform" aria-label="What this remix changed">
            {(() => {
              const newServings = Number(servings) || baseVersion.servings;
              const scaled = newServings !== baseVersion.servings;
              const added = preview.diff.ingredientsAdded.length;
              const removed = preview.diff.ingredientsRemoved.length;
              const changed = preview.diff.ingredientsChanged.length;
              const stats: { key: string; label: string; tone: string }[] = [];
              if (scaled) stats.push({ key: 'serv', label: `${baseVersion.servings} → ${newServings} servings`, tone: 'scale' });
              if (added) stats.push({ key: 'add', label: `+${added} added`, tone: 'add' });
              if (removed) stats.push({ key: 'rem', label: `−${removed} removed`, tone: 'remove' });
              if (changed) stats.push({ key: 'chg', label: `${changed} adjusted`, tone: 'change' });
              // Honest AI-unavailable path: when deterministic fallback + mood selected + no real changes,
              // suppress the misleading "no changes" copy and show the accurate explanation instead.
              const isMoodOnlyEmpty =
                stats.length === 0 &&
                previewSource === 'deterministic' &&
                mood !== null;
              if (stats.length === 0 && !isMoodOnlyEmpty) {
                stats.push({ key: 'none', label: 'no changes — same as the base', tone: 'change' });
              }
              return stats.map((s) => (
                <span key={s.key} className={`remix-transform__stat remix-transform__stat--${s.tone}`}>{s.label}</span>
              ));
            })()}
          </div>
          {/* Honest copy: mood remixes require Shippie AI */}
          {previewSource === 'deterministic' && mood !== null && (() => {
            const newServings = Number(servings) || baseVersion.servings;
            const scaled = newServings !== baseVersion.servings;
            const hasRealChanges =
              scaled ||
              preview.diff.ingredientsAdded.length > 0 ||
              preview.diff.ingredientsRemoved.length > 0 ||
              preview.diff.ingredientsChanged.length > 0;
            return !hasRealChanges ? (
              <p className="remix-mood-unavailable">
                Mood remixes use the Shippie AI — not available standalone.
              </p>
            ) : null;
          })()}

          <p className="remix-rationale">{preview.rationale}</p>

          {preview.diff.ingredientsAdded.length > 0 && (
            <p className="diff-added">+ {preview.diff.ingredientsAdded.join(', ')}</p>
          )}
          {preview.diff.ingredientsRemoved.length > 0 && (
            <p className="diff-removed">− {preview.diff.ingredientsRemoved.join(', ')}</p>
          )}
          {preview.diff.ingredientsChanged.map((ch: { name: string; from: string; to: string }) => (
            <p key={`ing-${ch.name}`} className="diff-changed">
              {ch.name}: {ch.from} → {ch.to}
            </p>
          ))}

          <section className="remix-preview-section">
            <h4 className="remix-preview-heading">ingredients</h4>
            <ul className="ingredient-list">
              {preview.ingredients.map((ing) => (
                <li key={ing.id} className="ingredient-item">
                  {ing.qty != null && <span className="ing-qty">{ing.qty}</span>}
                  {ing.unit && <span className="ing-unit"> {ing.unit}</span>}{' '}
                  {ing.name}
                </li>
              ))}
            </ul>
          </section>

          <button type="button" className="remix-save-btn" onClick={handleSave}>
            save as new version
          </button>
        </div>
      )}
    </div>
  );
}
