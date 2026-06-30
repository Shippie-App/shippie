// palate. — Shelf screen (recipe library home)
// Shows all saved recipes as cards with version counts.

import React from 'react';
import type { Recipe, RecipeVersion } from '../lib/types.ts';

// ── Pure helpers (exported for unit tests) ────────────────────────────────────

export interface ShelfItem {
  recipeId: string;
  title: string;
  servings: number;
  versionCount: number;
  latestVersionId: string;
  createdAt: number;
}

/**
 * Build the sorted shelf card list from recipes + all versions.
 * Each card carries the version count and the latest version id.
 * Sorted newest-first by createdAt.
 */
export function buildShelfItems(
  recipes: Recipe[],
  versions: RecipeVersion[],
): ShelfItem[] {
  return recipes
    .map((r) => {
      const rv = versions.filter((v) => v.recipeId === r.id);
      const latest = rv.reduce<RecipeVersion | undefined>((best, v) => {
        if (!best || v.createdAt >= best.createdAt) return v;
        return best;
      }, undefined);
      return {
        recipeId: r.id,
        title: r.title,
        servings: r.servings,
        versionCount: rv.length,
        latestVersionId: latest?.id ?? r.rootVersionId,
        createdAt: r.createdAt,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

// ── Screen ────────────────────────────────────────────────────────────────────

interface Props {
  recipes: Recipe[];
  versions: RecipeVersion[];
  onCapture: () => void;
  onOpenRecipe: (recipeId: string) => void;
  /** Open the Discover surface (shared recipes). Optional — hides the entry if absent. */
  onDiscover?: () => void;
  /** Open the Pantry. Optional — hides the entry if absent. */
  onPantry?: () => void;
}

export function Shelf({ recipes, versions, onCapture, onOpenRecipe, onDiscover, onPantry }: Props) {
  const items = buildShelfItems(recipes, versions);

  return (
    <div className="shelf-screen">
      <div className="shelf-header">
        <div>
          <span className="shelf-kicker">Recipe remix studio</span>
          <h2 className="shelf-title">recipes</h2>
        </div>
        <div className="shelf-header-actions">
          {onPantry && (
            <button type="button" className="shelf-discover-btn" onClick={onPantry}>
              Pantry
            </button>
          )}
          {onDiscover && (
            <button type="button" className="shelf-discover-btn" onClick={onDiscover}>
              Discover
            </button>
          )}
          <button type="button" className="shelf-add-btn" onClick={onCapture}>
            Capture
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="shelf-empty">
          <span className="shelf-empty-mark" aria-hidden="true" />
          <h3>Start with one recipe.</h3>
          <p>Paste, type, or import a recipe, then remix it for allergies, servings, kit, or whatever tonight needs.</p>
          <div className="shelf-empty-tags" aria-label="Remix examples">
            <span>dairy-free</span>
            <span>higher protein</span>
            <span>scale servings</span>
          </div>
          <button type="button" className="shelf-add-btn" onClick={onCapture}>
            Capture recipe
          </button>
        </div>
      ) : (
        <ul className="shelf-list">
          {items.map((item) => (
            <li key={item.recipeId} className="shelf-card">
              <button
                type="button"
                className="shelf-card-button"
                onClick={() => onOpenRecipe(item.recipeId)}
              >
                <span className="shelf-card-title">{item.title}</span>
                <span className="shelf-card-meta">
                  serves {item.servings} ·{' '}
                  {item.versionCount} version{item.versionCount !== 1 ? 's' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
