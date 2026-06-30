// Ferment — Start Batch. Category grid → 3-step wizard (template → formula →
// preview & start). On start, builds a real batch via buildBatchFromTemplate
// and hands it up to be persisted + shown on the timeline.

import { useState } from 'react';
import type { FermentationBatch, FermentationCategory } from '../lib/types.ts';
import {
  templatesForCategory,
  blankTemplate,
  buildBatchFromTemplate,
  type FermentationTemplate,
} from '../lib/templates.ts';
import { formatDurationHours, formatRelativeHours } from '../lib/time.ts';
import { C, FONT, stageColor } from '../lib/theme.ts';
import { Icon } from './Icon.tsx';

interface CategoryOption {
  id: FermentationCategory;
  lbl: string;
  ic: string;
  desc: string;
}

const CATEGORIES: CategoryOption[] = [
  { id: 'bread', lbl: 'Bread', ic: 'grain', desc: 'Sourdough, levain, country loaf' },
  { id: 'pizza', lbl: 'Pizza', ic: 'flame', desc: '72h, Napoletana, thin crust' },
  { id: 'beer', lbl: 'Beer / Cider', ic: 'bottle', desc: 'Ale, lager, hard cider' },
  { id: 'lacto', lbl: 'Pickles / Lacto', ic: 'jar', desc: 'Kimchi, sauerkraut, pickles' },
  { id: 'kombucha', lbl: 'Kombucha / Yoghurt', ic: 'flask', desc: 'SCOBY, dairy cultures' },
  { id: 'custom', lbl: 'Custom', ic: 'plus', desc: 'Define your own timeline' },
];

export function StartBatch({
  now,
  onStart,
  onOpenRules,
}: {
  now: number;
  onStart: (batch: FermentationBatch) => void;
  onOpenRules?: () => void;
}) {
  const [category, setCategory] = useState<FermentationCategory | null>(null);
  const [step, setStep] = useState(0);
  const [template, setTemplate] = useState<FermentationTemplate | null>(null);
  const [name, setName] = useState('');
  const [formula, setFormula] = useState<Record<string, string | number>>({});

  function reset() {
    setCategory(null);
    setStep(0);
    setTemplate(null);
    setName('');
    setFormula({});
  }

  if (step === 0 || !category) {
    return (
      <div style={{ height: '100%', overflowY: 'auto', padding: '16px 16px 80px' }}>
        <h2 style={{ fontFamily: FONT.display, fontSize: 22, fontWeight: 500, color: C.ink, marginBottom: 4 }}>
          Start a Batch
        </h2>
        <p style={{ fontSize: 12, color: C.muted, marginBottom: 18 }}>Choose a fermentation type.</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setCategory(c.id);
                setStep(1);
              }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                padding: 14,
                borderRadius: 8,
                border: `1px solid ${C.border}`,
                background: C.surface,
                textAlign: 'left',
                gap: 6,
              }}
            >
              <Icon name={c.ic} size={20} color={C.amber} />
              <div style={{ fontSize: 13, fontWeight: 500, color: C.ink }}>{c.lbl}</div>
              <div style={{ fontSize: 10, color: C.muted, lineHeight: 1.4 }}>{c.desc}</div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const titles = ['', 'Choose Template', 'Enter Formula', 'Preview & Start'];
  const templates = [...templatesForCategory(category), blankTemplate(category)];

  function next() {
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    const tpl = template ?? blankTemplate(category!);
    const batch = buildBatchFromTemplate(tpl, { name: name || tpl.name, formula }, now);
    onStart(batch);
    reset();
  }

  function back() {
    if (step > 1) setStep(step - 1);
    else reset();
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div
        style={{
          padding: '10px 16px',
          borderBottom: `1px solid ${C.border}`,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexShrink: 0,
          background: C.surface,
        }}
      >
        <button
          onClick={back}
          aria-label="Back"
          style={{ border: 'none', background: C.bgDark, width: 32, height: 32, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="chevL" size={13} color={C.mid} />
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: C.ink }}>{titles[step]}</div>
          <div style={{ fontSize: 9, color: C.muted }}>Step {step} of 3</div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {[1, 2, 3].map((n) => (
            <div key={n} style={{ width: n <= step ? 18 : 5, height: 5, borderRadius: 3, background: n <= step ? C.amber : C.border }} />
          ))}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
        {step === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {templates.map((t) => {
              const sel = template?.id === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTemplate(t)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '11px 13px',
                    border: `1px solid ${sel ? C.amber : C.border}`,
                    borderRadius: 7,
                    background: sel ? C.amberBg : C.surface,
                    textAlign: 'left',
                    gap: 3,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 500, color: C.ink }}>{t.name}</div>
                  <div style={{ fontSize: 10, color: C.muted }}>{t.description}</div>
                </button>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <FormulaStep
            category={category}
            template={template ?? blankTemplate(category)}
            name={name}
            onName={setName}
            formula={formula}
            onFormula={setFormula}
            onOpenRules={onOpenRules}
          />
        )}

        {step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <PreviewStep template={template ?? blankTemplate(category)} />
            <div style={{ padding: 14, background: C.bgDark, borderRadius: 8 }}>
              <div style={{ fontSize: 10, color: C.muted, marginBottom: 3 }}>Template</div>
              <div style={{ fontFamily: FONT.display, fontSize: 17, fontWeight: 500, color: C.ink }}>
                {name || template?.name || 'Custom batch'}
              </div>
            </div>
            <div style={{ padding: 14, background: C.sageBg, borderRadius: 8, border: `1px solid ${C.sage}33` }}>
              <div style={{ fontSize: 10, fontWeight: 500, color: C.sage, marginBottom: 5 }}>✓ Ready to track</div>
              <p style={{ fontSize: 11, color: C.mid, lineHeight: 1.6 }}>
                Your batch appears on the timeline immediately. Intervention windows pulse when action is needed.
              </p>
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', borderTop: `1px solid ${C.border}`, flexShrink: 0, background: C.surface }}>
        <button
          onClick={next}
          disabled={step === 1 && !template}
          style={{
            width: '100%',
            padding: 14,
            minHeight: 48,
            background: step === 1 && !template ? C.faint : C.amber,
            color: 'white',
            border: 'none',
            borderRadius: 8,
            fontSize: 14,
            fontWeight: 500,
            cursor: step === 1 && !template ? 'not-allowed' : 'pointer',
          }}
        >
          {step < 3 ? 'Continue' : 'Start Batch'}
        </button>
      </div>
    </div>
  );
}

function FormulaStep({
  category,
  template,
  name,
  onName,
  formula,
  onFormula,
  onOpenRules,
}: {
  category: FermentationCategory;
  template: FermentationTemplate;
  name: string;
  onName: (v: string) => void;
  formula: Record<string, string | number>;
  onFormula: (f: Record<string, string | number>) => void;
  onOpenRules?: () => void;
}) {
  const fields = formulaFields(category);
  const showPreferment = category === 'bread' || category === 'pizza';
  const preferment = String(formula.preferment ?? template.defaultFormula?.preferment ?? 'direct');
  function set(key: string, value: number) {
    onFormula({ ...formula, [key]: value });
  }
  return (
    <div>
      <p style={{ fontSize: 11, color: C.muted, marginBottom: 14, lineHeight: 1.5 }}>
        Name your batch and enter its formula. These are stored with the batch for reference.
      </p>
      <div style={{ marginBottom: 11 }}>
        <label style={{ display: 'block', fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 500, letterSpacing: '0.04em' }}>
          Batch name
        </label>
        <input
          className="ferment-input"
          style={{ fontFamily: FONT.sans }}
          value={name}
          placeholder="e.g. Saturday loaf"
          onChange={(e) => onName(e.target.value)}
        />
      </div>
      {showPreferment && (
        <div style={{ marginBottom: 11 }}>
          <label style={{ display: 'block', fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 500, letterSpacing: '0.04em' }}>
            Preferment
          </label>
          <select
            className="ferment-input"
            value={preferment}
            onChange={(e) => onFormula({ ...formula, preferment: e.target.value })}
            style={{ fontFamily: FONT.sans }}
          >
            <option value="direct">Direct dough</option>
            <option value="levain">Levain</option>
            <option value="poolish">Poolish</option>
            <option value="biga">Biga</option>
            <option value="commercial yeast">Commercial yeast</option>
          </select>
        </div>
      )}
      {fields.map((f) => (
        <div key={f.key} style={{ marginBottom: 11 }}>
          <label style={{ display: 'block', fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 500, letterSpacing: '0.04em' }}>
            {f.label}
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <input
              className="ferment-input"
              type="number"
              min={f.min}
              max={f.max}
              step={f.step}
              value={numberValue(formula[f.key] ?? template.defaultFormula?.[f.key], f.def)}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) set(f.key, v);
              }}
              style={{ flex: 1 }}
            />
            {f.unit && <span style={{ fontSize: 11, color: C.muted, minWidth: 20 }}>{f.unit}</span>}
          </div>
        </div>
      ))}
      {onOpenRules && (
        <button
          type="button"
          onClick={onOpenRules}
          style={{
            marginTop: 4,
            border: 'none',
            background: 'transparent',
            color: C.amber,
            fontFamily: FONT.sans,
            fontSize: 11,
            fontWeight: 500,
            padding: 0,
            cursor: 'pointer',
          }}
        >
          Need the numbers? Open baker's calculators →
        </button>
      )}
    </div>
  );
}

function numberValue(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

interface FormulaField {
  key: string;
  label: string;
  unit: string;
  def: number;
  min: number;
  max: number;
  step: number;
}

function formulaFields(category: FermentationCategory): FormulaField[] {
  if (category === 'bread' || category === 'pizza') {
    return [
      { key: 'flour', label: 'Flour weight', unit: 'g', def: 700, min: 100, max: 5000, step: 10 },
      { key: 'hydration', label: 'Hydration', unit: '%', def: 75, min: 50, max: 100, step: 0.5 },
      { key: 'salt', label: 'Salt', unit: '%', def: 2.1, min: 1, max: 3, step: 0.1 },
      { key: 'starter', label: 'Starter / Levain', unit: '%', def: 20, min: 5, max: 50, step: 1 },
    ];
  }
  if (category === 'lacto') {
    return [
      { key: 'vegWeight', label: 'Vegetable weight', unit: 'g', def: 800, min: 100, max: 5000, step: 10 },
      { key: 'waterWeight', label: 'Water weight', unit: 'g', def: 1000, min: 100, max: 5000, step: 10 },
      { key: 'salinity', label: 'Target salinity', unit: '%', def: 3.5, min: 1, max: 8, step: 0.1 },
    ];
  }
  if (category === 'beer') {
    return [
      { key: 'OG', label: 'Original gravity', unit: 'SG', def: 1.052, min: 1.02, max: 1.12, step: 0.001 },
      { key: 'FG', label: 'Target FG', unit: 'SG', def: 1.01, min: 1.0, max: 1.03, step: 0.001 },
      { key: 'volume', label: 'Batch volume', unit: 'L', def: 20, min: 5, max: 100, step: 1 },
    ];
  }
  return [
    { key: 'starter', label: 'Starter %', unit: '%', def: 10, min: 2, max: 30, step: 0.5 },
    { key: 'temp', label: 'Temperature', unit: '°C', def: 23, min: 15, max: 45, step: 0.5 },
  ];
}

function PreviewStep({ template }: { template: FermentationTemplate }) {
  let cursor = 0;
  const stages = template.stages.map((s) => {
    const startH = cursor;
    cursor += s.durationH;
    return { ...s, startH };
  });
  const total = cursor;
  return (
    <div>
      <p style={{ fontSize: 11, color: C.muted, marginBottom: 14, lineHeight: 1.5 }}>
        Estimated timeline. It re-projects with the Kitchen Temp slider once the batch is live.
      </p>
      <div style={{ height: 36, background: C.bgDark, borderRadius: 7, overflow: 'hidden', position: 'relative', marginBottom: 14 }}>
        {stages.map((s, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: `${(s.startH / total) * 100}%`,
              width: `${(s.durationH / total) * 100}%`,
              top: 4,
              height: 28,
              background: stageColor(s.type, false),
              borderRadius: 2,
              display: 'flex',
              alignItems: 'center',
              padding: '0 4px',
              overflow: 'hidden',
            }}
          >
            {s.durationH / total > 0.08 && (
              <span style={{ fontSize: 8, color: 'rgba(255,255,255,.9)', whiteSpace: 'nowrap' }}>{s.name}</span>
            )}
          </div>
        ))}
      </div>
      {stages.map((s, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: `1px solid ${C.borderL}` }}>
          <div style={{ width: 7, height: 7, borderRadius: 1.5, background: stageColor(s.type, false), flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 11, color: C.mid }}>{s.name}</span>
          <span style={{ fontSize: 10, fontFamily: FONT.mono, color: C.muted }}>{formatDurationHours(s.durationH)}</span>
        </div>
      ))}
      <div style={{ marginTop: 14, padding: '9px 11px', background: C.amberBg, borderRadius: 6, fontFamily: FONT.mono, fontSize: 10, color: C.amber }}>
        Total: {formatDurationHours(total)} · Finish {formatRelativeHours(total)} from now
      </div>
    </div>
  );
}
