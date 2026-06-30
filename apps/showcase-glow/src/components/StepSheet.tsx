import { useState } from 'react';
import { Sheet } from './Sheet.tsx';
import { SafetyNote } from './SafetyNote.tsx';
import {
  PRODUCT_CATEGORIES,
  PRODUCT_CATEGORY_LABELS,
  TIME_OF_DAY_LABELS,
  type AvoidItem,
  type Product,
  type ProductCategory,
  type RoutineStep,
  type TimeOfDay,
} from '../db/schema.ts';
import { stepActives, type RoutineStepInput } from '../db/queries.ts';
import { FLAG_LABELS } from '../lib/ingredients.ts';
import { matchAvoid, targetFromKeys } from '../lib/avoid.ts';
import { analyseRoutineEntry, productIngredientText, routineActiveKeys, searchProducts } from '../lib/product-search.ts';

interface StepSheetProps {
  initial?: RoutineStep | null;
  products: Product[];
  avoid?: AvoidItem[];
  defaultTime: TimeOfDay;
  onClose(): void;
  onSave(input: RoutineStepInput, id?: string): void;
  onDelete?(id: string): void;
  onOpenIngredient?(key: string): void;
}

export function StepSheet({ initial, products, avoid = [], defaultTime, onClose, onSave, onDelete, onOpenIngredient }: StepSheetProps) {
  const startingProduct = initial?.product_id ? products.find((p) => p.id === initial.product_id) ?? null : null;
  const [productId, setProductId] = useState<string>(initial?.product_id ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<ProductCategory | ''>(initial?.category ?? '');
  const [time, setTime] = useState<TimeOfDay>(initial?.time_of_day ?? defaultTime);
  const [ingredients, setIngredients] = useState(() => (startingProduct ? productIngredientText(startingProduct) : ''));

  const selectedProduct = productId ? products.find((p) => p.id === productId) ?? null : null;
  const productMatches = searchProducts(name, products, 5).filter((hit) => hit.product.id !== productId);
  const parsed = analyseRoutineEntry(name, ingredients);
  const storedStepActives = initial ? stepActives(initial) : [];
  const changedFreeText = name.trim() !== (initial?.name ?? '').trim() || ingredients.trim().length > 0;
  const activeKeys = !selectedProduct && storedStepActives.length > 0 && !changedFreeText
    ? storedStepActives
    : routineActiveKeys(name, ingredients, selectedProduct);
  const avoidMatches = matchAvoid(
    targetFromKeys(activeKeys, parsed.ingredients.length > 0 ? parsed.ingredients : [name]),
    avoid,
  );

  const pickProduct = (id: string) => {
    setProductId(id);
    const p = products.find((x) => x.id === id);
    if (p) {
      setName(p.name);
      if (p.category) setCategory(p.category);
      setIngredients(productIngredientText(p));
    }
  };

  const updateName = (value: string) => {
    setName(value);
    if (productId && selectedProduct && value.trim() !== selectedProduct.name) setProductId('');
  };

  const updateIngredients = (value: string) => {
    setIngredients(value);
    if (productId && selectedProduct && value.trim() !== productIngredientText(selectedProduct)) setProductId('');
  };

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(
      {
        product_id: productId || undefined,
        name: trimmed,
        category: category || undefined,
        actives: activeKeys,
        time_of_day: time,
      },
      initial?.id,
    );
  };

  return (
    <Sheet title={initial ? 'Edit step' : 'Add step'} onClose={onClose}>
      <div className="field">
        <label className="field__label">
          Find or name product
          {selectedProduct && <span className="field__hint">linked from shelf</span>}
        </label>
        <input className="input" value={name} onChange={(e) => updateName(e.target.value)} placeholder="e.g. Retinol serum or BHA exfoliant" />
        {productMatches.length > 0 && (
          <div className="product-match-list">
            {productMatches.map(({ product }) => (
              <button key={product.id} type="button" className="product-match" onClick={() => pickProduct(product.id)}>
                <span className="product-match__name">{product.name}</span>
                <span className="product-match__meta">
                  {product.brand ? `${product.brand} · ` : ''}
                  {product.category ? PRODUCT_CATEGORY_LABELS[product.category] : 'Shelf product'}
                </span>
              </button>
            ))}
          </div>
        )}
        {products.length === 0 && (
          <div className="field__hint" style={{ marginTop: 8 }}>Add products to your shelf or paste ingredients below.</div>
        )}
      </div>
      <div className="field">
        <label className="field__label">Category</label>
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value as ProductCategory)}>
          <option value="">Choose…</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {PRODUCT_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label">
          Ingredients
          <span className="field__hint">optional label paste</span>
        </label>
        <textarea
          className="textarea"
          value={ingredients}
          onChange={(e) => updateIngredients(e.target.value)}
          placeholder="Aqua, Glycerin, Niacinamide, Retinol..."
        />
      </div>
      {(parsed.actives.length > 0 || parsed.flags.length > 0 || avoidMatches.length > 0) && (
        <div className="routine-detect">
          <label className="field__label">Glow detected</label>
          {parsed.actives.length > 0 && (
            <div className="chips">
              {parsed.actives.map((active) => (
                <button
                  key={active.key}
                  type="button"
                  className="chip chip--on"
                  style={onOpenIngredient ? undefined : { cursor: 'default' }}
                  onClick={onOpenIngredient ? () => onOpenIngredient(active.key) : undefined}
                >
                  {active.label}
                </button>
              ))}
            </div>
          )}
          {parsed.flags.length > 0 && (
            <div className="chips" style={{ marginTop: 10 }}>
              {parsed.flags.map((flag) => (
                <span key={flag.kind} className="chip routine-detect__warn">
                  {FLAG_LABELS[flag.kind]}
                </span>
              ))}
            </div>
          )}
          {avoidMatches.length > 0 && (
            <div className="avoid-flag" style={{ marginTop: 10 }}>
              <span className="avoid-flag__dot" />
              On your avoid-list: {avoidMatches.map((m) => m.trigger).join(', ')}
            </div>
          )}
          {(parsed.flags.length > 0 || avoidMatches.length > 0) && (
            <SafetyNote tone={avoidMatches.length > 0 ? 'hard' : 'caution'} label="Routine warning">
              Glow matched known watch-out rules from your ingredient text. This is conservative guidance, not proof of irritation.
            </SafetyNote>
          )}
          <div className="routine-detect__hint">Saved with this step so Glow can warn about routine conflicts.</div>
        </div>
      )}
      <div className="field">
        <label className="field__label">When</label>
        <div className="chips">
          {(['am', 'pm', 'both'] as TimeOfDay[]).map((t) => (
            <button key={t} type="button" className={`chip${time === t ? ' chip--on' : ''}`} onClick={() => setTime(t)}>
              {TIME_OF_DAY_LABELS[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="sheet-actions">
        <button className="btn-primary" type="button" onClick={save} disabled={!name.trim()}>
          {initial ? 'Save step' : 'Add to routine'}
        </button>
        {initial && onDelete && (
          <button className="btn-ghost" type="button" style={{ marginTop: 10 }} onClick={() => onDelete(initial.id)}>
            Remove step
          </button>
        )}
      </div>
    </Sheet>
  );
}
