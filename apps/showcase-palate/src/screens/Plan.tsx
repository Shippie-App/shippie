// palate. — Meal planner screen
// Displays a plan's days, lets you add/remove recipe entries, shows shopping list.

import { useState } from 'react';
import type { MealPlan, Recipe, RecipeVersion } from '../lib/recipe-types.ts';
import { buildShoppingList, planEntriesByDay, createPlan } from '../lib/plan.ts';

// Re-export pure helper so Plan.test.ts can import it from here without
// going directly to plan.ts (keeps test import paths short and obvious).
export { planEntriesByDay } from '../lib/plan.ts';

// ─── types ────────────────────────────────────────────────────────────────────

export type PlanEntry = MealPlan['entries'][number];

interface PlanProps {
  /** The active plan, or null if none exists yet. */
  plan: MealPlan | null;
  recipes: Recipe[];
  versions: RecipeVersion[];
  /** Called when the user creates a brand-new plan. */
  onCreatePlan: (plan: MealPlan) => void;
  /** Called when the user adds an entry to the active plan. */
  onAddEntry: (entry: PlanEntry) => void;
  /** Called with the global index to remove from the active plan's entries array. */
  onRemoveEntry: (index: number) => void;
  /** Called when the user wants to share the plan's shopping list as an intent. */
  onBroadcastShoppingList?: () => void;
  /** Opens a planned recipe/version in the recipe screen. */
  onOpenRecipe?: (recipeId: string, versionId?: string) => void;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Generate a ISO-date (YYYY-MM-DD) string for every day in [start, end] inclusive. */
function daysInRange(start: string, end: string): string[] {
  const dates: string[] = [];
  const cur = new Date(start);
  const endDate = new Date(end);
  // Guard against runaway loops (max 60 days)
  let guard = 0;
  while (cur <= endDate && guard < 60) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return dates;
}

/** Format a YYYY-MM-DD date string to a short label like "Wed 25 Jun". */
function fmtDate(iso: string): string {
  try {
    const d = new Date(`${iso}T12:00:00`);
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  } catch {
    return iso;
  }
}

/** Returns today's date as a YYYY-MM-DD string. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Returns a YYYY-MM-DD string `n` days from today. */
function isoInNDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

// ─── component ────────────────────────────────────────────────────────────────

export function Plan({
  plan,
  recipes,
  versions,
  onCreatePlan,
  onAddEntry,
  onRemoveEntry,
  onBroadcastShoppingList,
  onOpenRecipe,
}: PlanProps) {
  const [addDate, setAddDate] = useState<string>('');
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>('');
  const [shareNotice, setShareNotice] = useState('');

  // ── Empty state: no plan yet ─────────────────────────────────────────────
  if (!plan) {
    return (
      <div className="plan-screen plan-empty-state">
        <div className="plan-empty-inner">
          <p className="plan-empty-headline">No plan yet.</p>
          <p className="plan-empty-sub">Build a week of meals and get a shopping list automatically.</p>
          <button
            type="button"
            className="btn-primary plan-create-btn"
            onClick={() =>
              onCreatePlan(createPlan({ start: todayIso(), end: isoInNDays(6) }))
            }
          >
            Create a 7-day plan
          </button>
        </div>
      </div>
    );
  }

  // ── Active plan ──────────────────────────────────────────────────────────
  const dates = daysInRange(plan.range.start, plan.range.end);
  const shoppingList = buildShoppingList(plan, recipes, versions);

  function handleAdd() {
    if (!addDate || !selectedRecipeId) return;
    onAddEntry({ date: addDate, recipeId: selectedRecipeId });
    setSelectedRecipeId('');
  }

  function handleShareList() {
    onBroadcastShoppingList?.();
    setShareNotice(`Shared ${shoppingList.length} item${shoppingList.length === 1 ? '' : 's'}.`);
    window.setTimeout(() => setShareNotice(''), 1800);
  }

  return (
    <div className="plan-screen">
      <header className="plan-header">
        <h2 className="plan-title">Meal Planner</h2>
        <span className="plan-range-label">{fmtDate(plan.range.start)} – {fmtDate(plan.range.end)}</span>
      </header>

      {/* ── Days ──────────────────────────────────────────────────────── */}
      <section className="plan-days" aria-label="Plan days">
        {dates.map((date) => {
          const dayEntries = plan.entries
            .map((entry, i) => ({ entry, i }))
            .filter(({ entry }) => entry.date === date);

          return (
            <div key={date} className="plan-day">
              <div className="plan-day-label">{fmtDate(date)}</div>
              {dayEntries.length === 0 ? (
                <span className="plan-day-empty">nothing planned</span>
              ) : (
                <ul className="plan-day-entries">
                  {dayEntries.map(({ entry, i }) => {
                    const recipe = recipes.find((r) => r.id === entry.recipeId);
                    const label = recipe?.title ?? entry.recipeId;
                    return (
                      <li key={`${i}-${entry.recipeId}`} className="plan-entry">
                        {onOpenRecipe ? (
                          <button
                            type="button"
                            className="plan-entry-title"
                            onClick={() => onOpenRecipe(entry.recipeId, entry.versionId)}
                          >
                            {label}
                          </button>
                        ) : (
                          <span className="plan-entry-title">{label}</span>
                        )}
                        <button
                          type="button"
                          className="plan-remove-btn"
                          onClick={() => onRemoveEntry(i)}
                          aria-label={`Remove ${label}`}
                        >
                          ✕
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </section>

      {/* ── Add entry ─────────────────────────────────────────────────── */}
      {recipes.length > 0 && (
        <section className="plan-add-section" aria-label="Add to plan">
          <h3 className="plan-section-heading">Add a recipe</h3>
          <div className="plan-add-row">
            <select
              className="plan-select"
              value={addDate}
              onChange={(e) => setAddDate(e.target.value)}
              aria-label="Day"
            >
              <option value="">— pick day —</option>
              {dates.map((d) => (
                <option key={d} value={d}>{fmtDate(d)}</option>
              ))}
            </select>
            <select
              className="plan-select"
              value={selectedRecipeId}
              onChange={(e) => setSelectedRecipeId(e.target.value)}
              aria-label="Recipe"
            >
              <option value="">— pick recipe —</option>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>{r.title}</option>
              ))}
            </select>
            <button
              type="button"
              className="btn-primary plan-add-btn"
              onClick={handleAdd}
              disabled={!addDate || !selectedRecipeId}
            >
              Add
            </button>
          </div>
        </section>
      )}

      {/* ── Shopping list ─────────────────────────────────────────────── */}
      {shoppingList.length > 0 && (
        <section className="plan-shopping-section" aria-label="Shopping list">
          <div className="plan-shopping-header">
            <h3 className="plan-section-heading">Shopping list</h3>
            {onBroadcastShoppingList && (
              <button
                type="button"
                className="plan-share-btn"
                onClick={handleShareList}
                title="Share with other apps"
              >
                {shareNotice || 'Share list'}
              </button>
            )}
          </div>
          {shareNotice && <p className="plan-share-notice" aria-live="polite">{shareNotice}</p>}
          <ul className="plan-shopping-list">
            {shoppingList.map((item, idx) => (
              <li key={idx} className="plan-shopping-item">
                <span className="plan-shopping-qty">
                  {item.qty != null ? item.qty : ''}
                  {item.unit ? ` ${item.unit}` : ''}
                </span>
                <span className="plan-shopping-name">{item.item}</span>
                <span className="plan-shopping-sources">{item.sources.join(', ')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
