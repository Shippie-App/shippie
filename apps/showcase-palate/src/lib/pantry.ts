// palate. — pantry helpers. The pantry is a set of canonical ingredients the
// user has on hand; the shopping list subtracts it. Pure (no I/O).

import type { PantryItem, Unit } from './recipe-types.ts';
import { canonicalize } from './ingredients.ts';
import { newId } from './id.ts';
import type { PantryLine } from './plan.ts';

/** Build a PantryItem from a typed-in name (+ optional qty/unit), canonicalized. */
export function makePantryItem(name: string, qty?: number, unit?: Unit, now = Date.now()): PantryItem {
  const c = canonicalize(name);
  return {
    id: newId(),
    ingredientId: c.id,
    name: c.display,
    category: c.category,
    ...(qty != null ? { qty } : {}),
    ...(unit ? { unit } : {}),
    addedAt: now,
  };
}

/**
 * Add an item to the pantry. If the same canonical ingredient + unit is already
 * present, sum the quantities (so "add 200 g flour" twice → 400 g) rather than
 * duplicate. Different units for the same ingredient coexist (honest).
 */
export function addToPantry(pantry: PantryItem[], name: string, qty?: number, unit?: Unit, now = Date.now()): PantryItem[] {
  const item = makePantryItem(name, qty, unit, now);
  const idx = pantry.findIndex((p) => p.ingredientId === item.ingredientId && (p.unit ?? '') === (item.unit ?? ''));
  if (idx >= 0) {
    const existing = pantry[idx]!;
    const merged: PantryItem = {
      ...existing,
      qty: existing.qty != null && item.qty != null ? existing.qty + item.qty : (existing.qty ?? item.qty),
    };
    return pantry.map((p, i) => (i === idx ? merged : p));
  }
  return [...pantry, item];
}

/** Remove a pantry item by id. */
export function removeFromPantry(pantry: PantryItem[], id: string): PantryItem[] {
  return pantry.filter((p) => p.id !== id);
}

/** Project the pantry into the shape buildShoppingList subtracts against. */
export function toPantryLines(pantry: PantryItem[]): PantryLine[] {
  return pantry.map((p) => ({ ingredientId: p.ingredientId, qty: p.qty, unit: p.unit }));
}

/** Group pantry items by aisle/category for display. */
export function pantryByCategory(pantry: PantryItem[]): { category: string; items: PantryItem[] }[] {
  const map = new Map<string, PantryItem[]>();
  for (const p of pantry) {
    const list = map.get(p.category) ?? [];
    list.push(p);
    map.set(p.category, list);
  }
  return [...map.entries()].map(([category, items]) => ({ category, items }));
}
