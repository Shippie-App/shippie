import { useMemo, useRef, useState } from 'react';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import { StatusBar, ChevronLeft, ScanIcon, CameraIcon } from './icons.tsx';
import type { Store } from '../store.ts';
import { parseProduct, scoreProduct, verdictHeadline, isSensitiveProfile, type VerdictResult } from '../lib/recommendations.ts';
import { routineItem, stepsForTime } from '../lib/routine.ts';
import { visionExtractLabel } from '../lib/ai.ts';
import { FLAG_LABELS } from '../lib/ingredients.ts';
import { GoalFitStrip } from './GoalFitStrip.tsx';
import { SafetyNote } from './SafetyNote.tsx';

interface ScanProps {
  store: Store;
  shippie: Pick<ShippieIframeSdk, 'ai'>;
  onAddToShelf(prefill: { name?: string; brand?: string; ingredients: string }): void;
  onOpenIngredient(key: string): void;
}

const CATEGORY_TAG: Record<string, string> = {
  retinoid: 'retinoid',
  'exfoliating-acid': 'exfoliant',
  'vitamin-c': 'vit C',
  'benzoyl-peroxide': 'BPO',
  brightening: 'brightening',
  barrier: 'barrier',
  hydration: 'hydrator',
};

export function ScanScreen({ store, shippie, onAddToShelf, onOpenIngredient }: ScanProps) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [text, setText] = useState('');
  const [result, setResult] = useState<VerdictResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [visionMsg, setVisionMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sensitive = isSensitiveProfile([...store.profile.concerns, ...store.goals]);

  const analyse = () => {
    const product = parseProduct(text);
    const routineItems = ['am', 'pm']
      .flatMap((t) => stepsForTime(store.routine, t as 'am' | 'pm'))
      .map(routineItem);
    const byId = new Map(routineItems.map((i) => [i.id, i]));
    const r = scoreProduct(
      product,
      { sensitive, concerns: store.profile.concerns, goals: store.goals, avoid: store.avoid },
      [...byId.values()],
    );
    setResult(r);
    void store.saveScan({
      product_name: name.trim() || null,
      brand: brand.trim() || null,
      raw_ingredients: text,
      ingredients_json: JSON.stringify(product.ingredients),
      actives_json: JSON.stringify(product.actives.map((a) => a.key)),
      flags_json: JSON.stringify(product.flags.map((f) => f.kind)),
      verdict: r.verdict,
      source: 'manual',
    });
  };

  const onPickPhoto = async (file: File) => {
    setBusy(true);
    setVisionMsg(null);
    const extracted = await visionExtractLabel(shippie, file);
    setBusy(false);
    if (extracted.source === 'unavailable') {
      setVisionMsg('On-device label reading isn’t available here — paste or type the ingredients below instead.');
      return;
    }
    if (extracted.ingredientsText) setText(extracted.ingredientsText);
    if (extracted.productName && !name) setName(extracted.productName);
    if (extracted.brand && !brand) setBrand(extracted.brand);
    setVisionMsg('Label read — review the ingredients below before analysing.');
  };

  if (result) {
    return (
      <ResultView
        name={name}
        brand={brand}
        result={result}
        onBack={() => setResult(null)}
        onAdd={() => onAddToShelf({ name, brand, ingredients: text })}
        onOpenIngredient={onOpenIngredient}
      />
    );
  }

  return (
    <div className="screen">
      <StatusBar />
      <div className="screen__scroll">
        <div className="screen-head">
          <h1>Scan</h1>
        </div>
        <div className="scan-intro">
          <h2>Check a product</h2>
          <p>Paste or type the ingredient list — Glow flags actives, irritants, and conflicts with your routine. Works fully offline.</p>
        </div>

        {store.prefs.aiConsent && (
          <>
            <button type="button" className="scan-drop" onClick={() => fileRef.current?.click()}>
              <CameraIcon size={30} stroke="#BCBAB5" strokeWidth={1.3} />
              <div className="scan-drop__hint">
                {busy ? 'Reading label…' : 'Tap to photograph a label'}
                <br />
                <span style={{ fontSize: 11 }}>Optional · only sent when you tap</span>
              </div>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onPickPhoto(f);
                e.target.value = '';
              }}
            />
          </>
        )}
        {visionMsg && (
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: '12px 24px 0', lineHeight: 1.5 }}>{visionMsg}</p>
        )}

        <div className="section">
          <div className="field">
            <label className="field__label">Product name <span className="field__hint">optional</span></label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Retinol 0.5% in Squalane" />
          </div>
          <div className="field">
            <label className="field__label">Brand <span className="field__hint">optional</span></label>
            <input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. The Ordinary" />
          </div>
          <div className="field">
            <label className="field__label">Ingredients</label>
            <textarea
              className="textarea"
              style={{ minHeight: 130 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Aqua, Glycerin, Niacinamide, Retinol, Squalane…"
            />
          </div>
        </div>

        <div className="section" style={{ paddingBottom: 24 }}>
          <button className="btn-primary" type="button" onClick={analyse} disabled={!text.trim()}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'center' }}>
              <ScanIcon size={18} stroke="#fff" /> Analyse ingredients
            </span>
          </button>
        </div>
        <div style={{ height: 16 }} />
      </div>
    </div>
  );
}

function ResultView({
  name,
  brand,
  result,
  onBack,
  onAdd,
  onOpenIngredient,
}: {
  name: string;
  brand: string;
  result: VerdictResult;
  onBack(): void;
  onAdd(): void;
  onOpenIngredient(key: string): void;
}) {
  const profileFlags = useMemo(() => result.flags, [result.flags]);
  return (
    <div className="screen">
      <StatusBar />
      <div className="screen__scroll">
        <div className="back-nav">
          <button type="button" onClick={onBack} aria-label="Back">
            <ChevronLeft />
          </button>
          <span>Scan Result</span>
        </div>

        <div className="section" style={{ paddingTop: 18, paddingBottom: 16, borderBottom: '1px solid var(--line-soft)' }}>
          <div style={{ fontSize: 16, fontWeight: 500, lineHeight: 1.35, color: 'var(--ink)', marginBottom: 4 }}>
            {name || 'Scanned product'}
          </div>
          {brand && <div style={{ fontSize: 12, color: 'var(--faint)', marginBottom: 14 }}>{brand}</div>}
          <div className={`verdict-chip verdict-chip--${result.verdict}`}>
            <span className="verdict-chip__dot" />
            {verdictHeadline(result.verdict)}
          </div>
          {result.avoidMatches.length > 0 && (
            <div className="avoid-flag" style={{ marginTop: 12 }}>
              <span className="avoid-flag__dot" />
              On your avoid-list: {result.avoidMatches.map((m) => m.trigger).join(', ')}
            </div>
          )}
        </div>

        {result.goalFits.length > 0 && (
          <div className="section">
            <div className="eyebrow">For your goals</div>
            <GoalFitStrip fits={result.goalFits} />
          </div>
        )}

        {result.actives.length > 0 && (
          <div className="section">
            <div className="eyebrow">Key actives</div>
            <div className="active-table">
              {result.actives.map((a) => (
                <div className="active-row" key={a.key}>
                  <div>
                    <button type="button" className="active-row__name active-link" onClick={() => onOpenIngredient(a.key)}>
                      {a.label}
                    </button>
                    <div className="active-row__benefit">{a.benefit}</div>
                  </div>
                  <span className="active-row__tag">{CATEGORY_TAG[a.category] ?? a.category}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {profileFlags.length > 0 && (
          <div className="section">
            <div className="eyebrow">Evidence-aware watch-outs</div>
            <div className="chips">
              {profileFlags.map((f) => (
                <span key={f.kind} className="chip" style={{ cursor: 'default', borderColor: 'var(--caution)', color: 'var(--caution-text)', background: 'var(--caution-bg)' }}>
                  {FLAG_LABELS[f.kind]}
                </span>
              ))}
            </div>
            <SafetyNote tone="caution" label="What this means">
              These warnings come from known ingredient-family rules and your profile. They are not proof this product will irritate you; patch test and stop if your skin reacts.
            </SafetyNote>
          </div>
        )}

        <div className="section">
          <div className="eyebrow">For your skin &amp; routine</div>
          {result.routineConflicts.length === 0 && result.reasons.length > 0 ? (
            result.reasons.map((r, i) => (
              <div key={i} className="info-note" style={{ margin: '0 0 8px' }}>
                <div className="info-note__text">{r}</div>
              </div>
            ))
          ) : (
            <>
              {result.routineConflicts.map((c, i) => (
                <div key={i} className={`conflict conflict--${c.severity}`} style={{ margin: '0 0 8px' }}>
                  <div>
                    <div className="conflict__sev">
                      <span className="conflict__dot" />
                      {c.severity === 'hard' ? 'Hard conflict' : 'Caution'}
                    </div>
                    <div className="conflict__text">
                      {c.detail} {c.suggestion}
                    </div>
                  </div>
                </div>
              ))}
              {result.reasons
                .filter((r) => !result.routineConflicts.some((c) => r.startsWith(c.title)))
                .map((r, i) => (
                  <div key={`r${i}`} className="info-note" style={{ margin: '0 0 8px' }}>
                    <div className="info-note__text">{r}</div>
                  </div>
                ))}
            </>
          )}
          <SafetyNote tone="medical" label="Medical disclaimer">
            Conservative routine guidance only. Glow is not medical advice, diagnosis, or treatment; ask a dermatologist if something feels off.
          </SafetyNote>
        </div>

        <div className="section screen-actions">
          <button className="btn-primary" type="button" onClick={onAdd}>
            Add to Shelf
          </button>
        </div>
      </div>
    </div>
  );
}
