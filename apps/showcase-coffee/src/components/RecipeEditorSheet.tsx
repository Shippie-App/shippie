import { useMemo, useState } from 'react';
import { C, F } from '../tokens.ts';
import type { BrewMethod, Grinder, Recipe, RecipeStep } from '../types.ts';
import { isoNow, newId } from '../db.ts';
import { yieldFromRatio } from '../lib/recipe.ts';
import { Sheet } from './Sheet.tsx';
import { ghostBtnStyle, inputStyle, labelStyle, monoInputStyle, primaryBtnStyle } from './form.tsx';

const METHODS: BrewMethod[] = ['v60', 'aeropress', 'chemex', 'espresso', 'moka', 'frenchpress', 'coldbrew'];
const RATIO_PRESETS = ['1:2', '1:15', '1:16', '1:17'];

function defaultRecipe(bagId: string): Recipe {
  const now = isoNow();
  const ratio = '1:16';
  const dose = 15;
  return {
    id: newId('recipe'),
    bagId,
    method: 'v60',
    dose,
    yield: yieldFromRatio(dose, ratio),
    ratio,
    grindSetting: 'medium-fine',
    waterTemp: 94,
    totalTime: 180,
    steps: [
      { label: 'Bloom', targetTime: 30, targetVolume: 45 },
      { label: 'Pour', targetTime: 75, targetVolume: 150 },
      { label: 'Pour', targetTime: 120, targetVolume: 240 },
      { label: 'Drawdown', targetTime: 180, targetVolume: 240 },
    ],
    isActive: true,
    isDialled: true,
    createdAt: now,
    updatedAt: now,
  };
}

export interface RecipeEditorSheetProps {
  bagId: string;
  recipe?: Recipe;
  /** Available grinders from the user's cellar (optional; shown as a picker). */
  grinders?: Grinder[];
  onClose: () => void;
  onSave: (recipe: Recipe) => void;
}

export function RecipeEditorSheet({ bagId, recipe, grinders = [], onClose, onSave }: RecipeEditorSheetProps) {
  const [draft, setDraft] = useState<Recipe>(() => recipe ? { ...recipe, steps: recipe.steps.map((s) => ({ ...s })) } : defaultRecipe(bagId));
  const ratioIsPreset = RATIO_PRESETS.includes(draft.ratio);
  const projectedYield = useMemo(() => yieldFromRatio(draft.dose, draft.ratio), [draft.dose, draft.ratio]);

  function patch(p: Partial<Recipe>) {
    setDraft((prev) => ({ ...prev, ...p, updatedAt: isoNow() }));
  }

  function setDose(dose: number) {
    const next = Math.max(1, Math.min(80, dose));
    patch({ dose: next, yield: yieldFromRatio(next, draft.ratio) });
  }

  function setRatio(ratio: string) {
    patch({ ratio, yield: yieldFromRatio(draft.dose, ratio) });
  }

  function setTotalTimePart(part: 'minutes' | 'seconds', value: number) {
    const minutes = Math.floor(draft.totalTime / 60);
    const seconds = draft.totalTime % 60;
    const next = part === 'minutes'
      ? Math.max(0, value) * 60 + seconds
      : minutes * 60 + Math.max(0, Math.min(59, value));
    patch({ totalTime: Math.max(1, next) });
  }

  function updateStep(index: number, stepPatch: Partial<RecipeStep>) {
    patch({
      steps: draft.steps.map((step, i) => i === index ? { ...step, ...stepPatch } : step),
    });
  }

  function addStep() {
    const last = draft.steps[draft.steps.length - 1];
    patch({
      steps: [
        ...draft.steps,
        {
          label: 'Step',
          targetTime: last ? last.targetTime + 30 : 30,
          targetVolume: last ? last.targetVolume : projectedYield,
        },
      ],
    });
  }

  function removeStep(index: number) {
    patch({ steps: draft.steps.filter((_, i) => i !== index) });
  }

  function saveRecipe() {
    const now = isoNow();
    onSave({
      ...draft,
      bagId,
      yield: projectedYield,
      isDialled: true,
      createdAt: draft.createdAt || now,
      updatedAt: now,
    });
  }

  return (
    <Sheet title={recipe ? 'Edit recipe' : 'Dial in a recipe'} meta={draft.method.toUpperCase()} onClose={onClose}>
      <div className="recipe-editor">
        <label style={{ display: 'block' }}>
          <span style={labelStyle}>Method</span>
          <select style={inputStyle} value={draft.method} onChange={(e) => patch({ method: e.target.value as BrewMethod })}>
            {METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
          </select>
        </label>

        <div className="recipe-editor-pair">
          <Stepper label="Dose" value={`${draft.dose}g`} onMinus={() => setDose(draft.dose - 1)} onPlus={() => setDose(draft.dose + 1)} />
          <Stepper label="Temp" value={`${draft.waterTemp}C`} onMinus={() => patch({ waterTemp: Math.max(70, draft.waterTemp - 1) })} onPlus={() => patch({ waterTemp: Math.min(100, draft.waterTemp + 1) })} />
        </div>

        <div>
          <span style={labelStyle}>Ratio</span>
          <div className="recipe-editor-ratio">
            <select
              style={inputStyle}
              value={ratioIsPreset ? draft.ratio : 'custom'}
              onChange={(e) => {
                if (e.target.value !== 'custom') setRatio(e.target.value);
              }}
            >
              {RATIO_PRESETS.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
              <option value="custom">custom</option>
            </select>
            <input
              style={inputStyle}
              value={draft.ratio}
              onChange={(e) => setRatio(e.target.value)}
              aria-label="Ratio string"
            />
          </div>
          <div className="recipe-editor-yield">{projectedYield}g yield</div>
        </div>

        <label style={{ display: 'block' }}>
          <span style={labelStyle}>Grind setting</span>
          <input style={inputStyle} value={draft.grindSetting} onChange={(e) => patch({ grindSetting: e.target.value })} />
        </label>

        {/* Grinder picker — optional; only shown when the user has grinders */}
        {grinders.length > 0 && (
          <div className="recipe-editor-pair">
            <label style={{ display: 'block', flex: 1 }}>
              <span style={labelStyle}>Grinder</span>
              <select
                style={inputStyle}
                value={draft.grinderId ?? ''}
                onChange={(e) => patch({ grinderId: e.target.value || undefined })}
                aria-label="Grinder"
              >
                <option value="">— none —</option>
                {grinders.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'block', flex: 1 }}>
              <span style={labelStyle}>Clicks</span>
              <input
                style={monoInputStyle}
                type="number"
                min={0}
                max={999}
                placeholder="—"
                value={draft.clicks ?? ''}
                onChange={(e) => {
                  const v = parseInt(e.target.value);
                  patch({ clicks: isNaN(v) ? undefined : Math.max(0, Math.min(999, v)) });
                }}
                aria-label="Grinder click count"
              />
            </label>
          </div>
        )}

        <div>
          <span style={labelStyle}>Total time</span>
          <div className="recipe-editor-time">
            <input
              style={inputStyle}
              type="number"
              min={0}
              value={Math.floor(draft.totalTime / 60)}
              aria-label="Total minutes"
              onChange={(e) => setTotalTimePart('minutes', parseInt(e.target.value) || 0)}
            />
            <span className="recipe-editor-time-mark">m</span>
            <input
              style={inputStyle}
              type="number"
              min={0}
              max={59}
              value={draft.totalTime % 60}
              aria-label="Total seconds"
              onChange={(e) => setTotalTimePart('seconds', parseInt(e.target.value) || 0)}
            />
            <span className="recipe-editor-time-mark">s</span>
          </div>
        </div>

        <div>
          <div className="recipe-editor-section-head">
            <span style={labelStyle}>Steps</span>
            <button type="button" style={ghostBtnStyle} onClick={addStep}>+ step</button>
          </div>
          <div className="recipe-editor-steps">
            {draft.steps.map((step, index) => (
              <div key={index} className="recipe-editor-step">
                <input style={inputStyle} value={step.label} onChange={(e) => updateStep(index, { label: e.target.value })} aria-label="Step label" />
                <input style={inputStyle} type="number" min={1} value={step.targetTime} onChange={(e) => updateStep(index, { targetTime: parseInt(e.target.value) || 1 })} aria-label="Step time seconds" />
                <input style={inputStyle} type="number" min={0} value={step.targetVolume} onChange={(e) => updateStep(index, { targetVolume: parseInt(e.target.value) || 0 })} aria-label="Step volume grams" />
                <button type="button" className="recipe-editor-remove" onClick={() => removeStep(index)} aria-label="Remove step">-</button>
              </div>
            ))}
          </div>
        </div>

        {/* Share to Explore opt-in — matches the pattern in BagDetail + CupScoreSheet */}
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4, marginBottom: 6, cursor: 'pointer', minHeight: 44 }}>
          <input
            type="checkbox"
            checked={draft.sharedToExplore ?? false}
            onChange={(e) => patch({ sharedToExplore: e.target.checked })}
            style={{ accentColor: C.terracotta, width: 16, height: 16, flexShrink: 0 }}
          />
          <span style={{ fontFamily: F.sans, fontSize: 13, color: C.espressoMid }}>
            Share recipe to Explore
          </span>
        </label>

        <button type="button" onClick={saveRecipe} style={primaryBtnStyle('terracotta')}>
          Save recipe
        </button>
      </div>
    </Sheet>
  );
}
function Stepper({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <div className="recipe-editor-stepper">
      <span style={labelStyle}>{label}</span>
      <div className="recipe-editor-stepper-row">
        <button type="button" onClick={onMinus}>-</button>
        <span>{value}</span>
        <button type="button" onClick={onPlus}>+</button>
      </div>
    </div>
  );
}
