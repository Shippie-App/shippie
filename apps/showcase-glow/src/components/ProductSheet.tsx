import { useState } from 'react';
import { Sheet } from './Sheet.tsx';
import {
  EFFICACY_LABELS,
  PRODUCT_CATEGORIES,
  PRODUCT_CATEGORY_LABELS,
  type AvoidItem,
  type Efficacy,
  type GoalKey,
  type Product,
  type ProductCategory,
  type ProductStatus,
} from '../db/schema.ts';
import { parseProduct } from '../lib/recommendations.ts';
import { goalFit } from '../lib/goal-fit.ts';
import { FLAG_LABELS } from '../lib/ingredients.ts';
import { GoalFitStrip } from './GoalFitStrip.tsx';
import { SafetyNote } from './SafetyNote.tsx';
import type { ProductInput } from '../db/queries.ts';

interface ProductSheetProps {
  initial?: Product | null;
  /** Prefill from a scan. */
  prefill?: { name?: string; brand?: string; ingredients?: string } | null;
  userGoals?: GoalKey[];
  onClose(): void;
  onSave(input: ProductInput, id?: string): void;
  onDelete?(id: string): void;
  onOpenIngredient?(key: string): void;
  /** Add this product's irritants to the avoid-list (reaction → avoid). */
  onAddAvoid?(items: AvoidItem[]): void | Promise<void>;
}

export function ProductSheet({ initial, prefill, userGoals = [], onClose, onSave, onDelete, onOpenIngredient, onAddAvoid }: ProductSheetProps) {
  const [name, setName] = useState(initial?.name ?? prefill?.name ?? '');
  const [brand, setBrand] = useState(initial?.brand ?? prefill?.brand ?? '');
  const [category, setCategory] = useState<ProductCategory | ''>(initial?.category ?? '');
  const [ingredients, setIngredients] = useState(() => {
    if (initial?.ingredients_json) {
      try {
        return (JSON.parse(initial.ingredients_json) as string[]).join(', ');
      } catch {
        return '';
      }
    }
    return prefill?.ingredients ?? '';
  });
  const [openedAt, setOpenedAt] = useState(initial?.opened_at ?? '');
  const [expiry, setExpiry] = useState(initial?.expiry_months != null ? String(initial.expiry_months) : '');
  const [status, setStatus] = useState<ProductStatus>(initial?.status ?? 'active');
  const [efficacy, setEfficacy] = useState<Efficacy | null>(initial?.efficacy ?? null);
  const [retiredReason, setRetiredReason] = useState(initial?.retired_reason ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [avoidAdded, setAvoidAdded] = useState(false);

  const parsed = parseProduct(ingredients);
  const goalFits = userGoals.length > 0 && parsed.actives.length > 0 ? goalFit(parsed.actives, parsed.flags, userGoals) : [];
  const showIngredientReadout = parsed.actives.length > 0 || parsed.flags.length > 0 || goalFits.length > 0;
  const showReactionPrompt = (efficacy === 'poor' || status === 'retired') && parsed.flags.length > 0 && !!onAddAvoid;

  const addIrritantsToAvoid = () => {
    if (!onAddAvoid) return;
    setAvoidAdded(true);
    void Promise.resolve(
      onAddAvoid(parsed.flags.map((f) => ({ kind: 'custom' as const, value: f.ingredient, label: f.label, reason: 'reacted' }))),
    ).catch(() => setAvoidAdded(false));
  };

  const save = () => {
    if (!name.trim()) return;
    const input: ProductInput = {
      name: name.trim(),
      brand: brand.trim() || undefined,
      category: category || undefined,
      ingredients: parsed.ingredients,
      actives: parsed.actives.map((a) => a.key),
      opened_at: openedAt || undefined,
      expiry_months: expiry ? Number(expiry) : undefined,
      status,
      efficacy: efficacy ?? undefined,
      retired_reason: status === 'retired' ? retiredReason.trim() || undefined : undefined,
      notes: notes.trim() || undefined,
    };
    onSave(input, initial?.id);
  };

  return (
    <Sheet title={initial ? 'Edit product' : 'Add product'} onClose={onClose}>
      <div className="field">
        <label className="field__label">Product name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hydrating Cleanser" />
      </div>
      <div className="field">
        <label className="field__label">Brand</label>
        <input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. CeraVe" />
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
          <span className="field__hint">comma or newline separated</span>
        </label>
        <textarea
          className="textarea"
          value={ingredients}
          onChange={(e) => {
            setIngredients(e.target.value);
            setAvoidAdded(false);
          }}
          placeholder="Aqua, Glycerin, Niacinamide…"
        />
        {showIngredientReadout && (
          <div className="routine-detect">
            <label className="field__label">Glow detected</label>
            {parsed.actives.length > 0 && (
              <div className="chips">
                {parsed.actives.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    className="chip chip--on"
                    style={onOpenIngredient ? undefined : { cursor: 'default' }}
                    onClick={onOpenIngredient ? () => onOpenIngredient(a.key) : undefined}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            )}
            {parsed.flags.length > 0 && (
              <div className="chips" style={{ marginTop: 10 }}>
                {parsed.flags.map((flag) => (
                  <span key={`${flag.kind}:${flag.ingredient}`} className="chip routine-detect__warn">
                    {FLAG_LABELS[flag.kind]}
                  </span>
                ))}
              </div>
            )}
            {parsed.flags.length > 0 && (
              <SafetyNote tone="caution" label="Evidence-aware watch-out">
                Glow matched common ingredient watch-out rules from the label. This is conservative guidance, not proof this product will irritate you.
              </SafetyNote>
            )}
            {goalFits.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <label className="field__label">For your goals</label>
                <GoalFitStrip fits={goalFits} />
              </div>
            )}
            <div className="routine-detect__hint">Saved to your shelf so future scans and routine checks can warn you.</div>
          </div>
        )}
      </div>
      <div className="btn-row" style={{ marginBottom: 18 }}>
        <div className="field" style={{ flex: 1, marginBottom: 0 }}>
          <label className="field__label">Opened</label>
          <input className="input" type="date" value={openedAt} onChange={(e) => setOpenedAt(e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, marginBottom: 0 }}>
          <label className="field__label">Expiry (months)</label>
          <input className="input" type="number" inputMode="numeric" value={expiry} onChange={(e) => setExpiry(e.target.value)} placeholder="12" />
        </div>
      </div>
      <div className="field">
        <label className="field__label">How's it working?</label>
        <div className="chips">
          {(['helping', 'neutral', 'poor'] as Efficacy[]).map((e) => (
            <button key={e} type="button" className={`chip${efficacy === e ? ' chip--on' : ''}`} onClick={() => setEfficacy(efficacy === e ? null : e)}>
              {EFFICACY_LABELS[e]}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field__label">Status</label>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value as ProductStatus)}>
          <option value="active">On shelf</option>
          <option value="archived">Archived</option>
          <option value="retired">Retired</option>
        </select>
      </div>
      {status === 'retired' && (
        <div className="field">
          <label className="field__label">Retired because</label>
          <input className="input" value={retiredReason} onChange={(e) => setRetiredReason(e.target.value)} placeholder="e.g. caused breakouts" />
        </div>
      )}
      {showReactionPrompt && (
        <div style={{ marginBottom: 18 }}>
          <SafetyNote tone="hard" label="Reaction warning">
            Did your skin react? Glow found potential irritants ({parsed.flags.map((f) => f.label).join(', ')}). This is a watch-out, not proof of cause.
          </SafetyNote>
          <button type="button" className="btn-ghost" style={{ borderColor: 'var(--hard-border)', color: 'var(--hard-text)' }} onClick={addIrritantsToAvoid} disabled={avoidAdded}>
            {avoidAdded ? 'Added to avoid-list' : 'Add to avoid-list'}
          </button>
        </div>
      )}
      <div className="field">
        <label className="field__label">Notes</label>
        <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to remember…" />
      </div>

      <div className="sheet-actions">
        <button className="btn-primary" type="button" onClick={save} disabled={!name.trim()}>
          {initial ? 'Save changes' : 'Add to shelf'}
        </button>
        {initial && onDelete && (
          <button className="btn-ghost" type="button" style={{ marginTop: 10 }} onClick={() => onDelete(initial.id)}>
            Delete product
          </button>
        )}
      </div>
    </Sheet>
  );
}
