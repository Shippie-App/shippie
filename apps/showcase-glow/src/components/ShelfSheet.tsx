import { Sheet } from './Sheet.tsx';
import { PlusIcon, ChevronRight } from './icons.tsx';
import { EFFICACY_LABELS, PRODUCT_CATEGORY_LABELS, type AvoidItem, type Product } from '../db/schema.ts';
import { productActives, productIngredients } from '../db/queries.ts';
import { matchAvoid, targetFromKeys } from '../lib/avoid.ts';

interface ShelfSheetProps {
  products: Product[];
  avoid: AvoidItem[];
  onClose(): void;
  onEdit(p: Product): void;
  onAdd(): void;
}

export function ShelfSheet({ products, avoid, onClose, onEdit, onAdd }: ShelfSheetProps) {
  const active = products.filter((p) => p.status !== 'archived' && p.status !== 'retired');
  const retired = products.filter((p) => p.status === 'retired');

  return (
    <Sheet title="Your shelf" onClose={onClose}>
      <button className="btn-primary" type="button" onClick={onAdd} style={{ marginBottom: 18 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'center' }}>
          <PlusIcon size={16} stroke="#fff" /> Add a product
        </span>
      </button>

      {active.length === 0 && retired.length === 0 && (
        <p style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, padding: '20px 0', lineHeight: 1.6 }}>
          Nothing on your shelf yet. Add a product, or scan an ingredient list to start.
        </p>
      )}

      {active.map((p) => (
        <ShelfRow key={p.id} product={p} avoid={avoid} onClick={() => onEdit(p)} />
      ))}

      {retired.length > 0 && (
        <>
          <div className="eyebrow" style={{ margin: '18px 0 8px' }}>
            Retired
          </div>
          {retired.map((p) => (
            <ShelfRow key={p.id} product={p} avoid={avoid} onClick={() => onEdit(p)} retired />
          ))}
        </>
      )}
    </Sheet>
  );
}

function ShelfRow({ product, avoid, onClick, retired }: { product: Product; avoid: AvoidItem[]; onClick(): void; retired?: boolean }) {
  const actives = productActives(product);
  const avoided = matchAvoid(targetFromKeys(actives, [product.name, ...productIngredients(product)]), avoid).length > 0;
  const meta = [product.brand, product.category ? PRODUCT_CATEGORY_LABELS[product.category] : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <button type="button" className={`shelf-item${retired ? ' shelf-item--retired' : ''}`} onClick={onClick} style={{ borderRadius: 12 }}>
      <span className="shelf-item__swatch" style={{ fontStyle: 'italic' }}>
        {product.name.charAt(0).toUpperCase()}
      </span>
      <span className="shelf-item__main">
        <span className="shelf-item__name">
          {product.name}
          {avoided && <span className="avoid-tag" style={{ marginLeft: 8 }}>avoid-list</span>}
        </span>
        <span className="shelf-item__meta">
          {meta || 'Product'}
          {actives.length > 0 ? ` · ${actives.length} active${actives.length === 1 ? '' : 's'}` : ''}
          {product.efficacy ? ` · ${EFFICACY_LABELS[product.efficacy]}` : ''}
          {retired && product.retired_reason ? ` · ${product.retired_reason}` : ''}
        </span>
      </span>
      <ChevronRight stroke="#BCBAB5" />
    </button>
  );
}
