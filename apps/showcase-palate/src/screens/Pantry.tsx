// palate. — Pantry screen. What you have on hand; the shopping list subtracts it.
import React, { useState } from 'react';
import type { PantryItem, Unit } from '../lib/types.ts';
import { pantryByCategory } from '../lib/pantry.ts';

const UNITS: Unit[] = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'oz', 'lb', 'piece'];

const CATEGORY_LABEL: Record<string, string> = {
  produce: 'Produce', 'dairy-eggs': 'Dairy & eggs', meat: 'Meat', seafood: 'Seafood',
  bakery: 'Bakery', 'dry-goods': 'Dry goods', spices: 'Spices', canned: 'Canned',
  condiments: 'Condiments', baking: 'Baking', frozen: 'Frozen', beverages: 'Drinks', other: 'Other',
};

interface Props {
  pantry: PantryItem[];
  onAdd: (name: string, qty?: number, unit?: Unit) => void;
  onRemove: (id: string) => void;
  onBack: () => void;
}

export function Pantry({ pantry, onAdd, onRemove, onBack }: Props) {
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState<Unit | ''>('');
  const groups = pantryByCategory(pantry);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const q = qty.trim() ? Number(qty) : undefined;
    onAdd(n, Number.isFinite(q as number) ? q : undefined, unit || undefined);
    setName(''); setQty(''); setUnit('');
  }

  return (
    <div className="pantry-screen">
      <div className="pantry-header">
        <button type="button" className="recipe-back-btn" onClick={onBack}>← back</button>
        <span className="eyebrow">Your kitchen</span>
        <h2 className="pantry-title">pantry</h2>
        <p className="pantry-sub">What you already have. Your shopping list quietly subtracts it.</p>
      </div>

      <form className="pantry-add" onSubmit={submit}>
        <input
          className="pantry-add__name"
          placeholder="Add an ingredient — e.g. olive oil"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Ingredient name"
        />
        <input
          className="pantry-add__qty"
          placeholder="qty"
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          aria-label="Quantity"
        />
        <select
          className="pantry-add__unit"
          value={unit}
          onChange={(e) => setUnit(e.target.value as Unit | '')}
          aria-label="Unit"
        >
          <option value="">unit</option>
          {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
        <button type="submit" className="pantry-add__btn">Add</button>
      </form>

      {pantry.length === 0 ? (
        <p className="pantry-empty">Nothing here yet. Add what's in your cupboards and fridge.</p>
      ) : (
        <div className="pantry-groups">
          {groups.map((g) => (
            <section key={g.category} className="pantry-group">
              <h3 className="pantry-group__title">{CATEGORY_LABEL[g.category] ?? g.category}</h3>
              {g.items.map((it) => (
                <div key={it.id} className="pantry-row">
                  <span className="pantry-row__name">{it.name}</span>
                  <span className="pantry-row__qty">{it.qty != null ? `${it.qty}${it.unit ? ' ' + it.unit : ''}` : (it.unit ?? '')}</span>
                  <button type="button" className="pantry-row__rm" onClick={() => onRemove(it.id)} aria-label={`Remove ${it.name}`}>×</button>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
