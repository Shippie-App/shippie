// palate. — More instruments (quiet word-list)
// DDT, Convert, Log (bake log), kitchen note

import React, { useState } from 'react';
import type { Bake, Formula, KitchenNote, GlanceWorkflow, GlanceStep, GlanceMode, Cook, CookTimerTemplate, CookPrepTask, CookRun, Ferment } from '../lib/types.ts';
import { ddtWaterTemp, VOLUME_TO_GRAMS, OVEN_MAP, SUBSTITUTIONS } from '../lib/engine.ts';
import { newId, saveBakePhoto } from '../lib/store.ts';
import { BackupPanel } from '../components/BackupPanel.tsx';

export type MoreView = 'index' | 'ddt' | 'convert' | 'log' | 'note' | 'workflows' | 'cooks';

interface Props {
  bakes: Bake[];
  ferments: Ferment[];
  formulas: Formula[];
  notes: KitchenNote[];
  workflows: GlanceWorkflow[];
  cooks: Cook[];
  cookRuns: CookRun[];
  activeCookId?: string;
  tonightsNote: string;
  initialView?: MoreView;
  onAddBake: (b: Bake) => void;
  onNoteChange: (content: string) => void;
  onTonightsNoteChange: (s: string) => void;
  onSaveWorkflow: (w: GlanceWorkflow) => void;
  onDeleteWorkflow: (id: string) => void;
  onSaveCook: (cook: Cook) => void;
  onDeleteCook: (id: string) => void;
}

export function More({ bakes, ferments, formulas, notes, workflows, cooks, cookRuns, activeCookId, tonightsNote, initialView = 'index', onAddBake, onNoteChange, onTonightsNoteChange, onSaveWorkflow, onDeleteWorkflow, onSaveCook, onDeleteCook }: Props) {
  const [view, setView] = useState<MoreView>(initialView);

  React.useEffect(() => {
    setView(initialView);
  }, [initialView]);

  function back() { setView('index'); }

  function exportLegacyData() {
    const data = { bakes, ferments, formulas, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `palate-kitchen-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (view === 'ddt') return <DdtScreen onBack={back} />;
  if (view === 'convert') return <ConvertScreen onBack={back} />;
  if (view === 'log') return <LogScreen bakes={bakes} formulas={formulas} onAddBake={onAddBake} onBack={back} />;
  if (view === 'note') return <NoteScreen note={tonightsNote} onChange={onTonightsNoteChange} onBack={back} />;
  if (view === 'workflows') return <WorkflowsScreen workflows={workflows} onSave={onSaveWorkflow} onDelete={onDeleteWorkflow} onBack={back} />;
  if (view === 'cooks') return <CooksScreen cooks={cooks} cookRuns={cookRuns} activeCookId={activeCookId} workflows={workflows} formulas={formulas} onSave={onSaveCook} onDelete={onDeleteCook} onBack={back} />;

  return (
    <div className="more-screen">
      <div className="more-header">
        <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--secondary)' }}>more instruments</span>
      </div>
      <div className="more-list">
        <button className="more-row" onClick={() => setView('ddt')}>
          <span className="more-row-name">DDT calculator</span>
          <span className="more-row-hint">desired dough temperature → water temp</span>
        </button>
        <button className="more-row" onClick={() => setView('convert')}>
          <span className="more-row-name">convert & substitute</span>
          <span className="more-row-hint">volume → grams, oven temps, substitutions</span>
        </button>
        <button className="more-row" onClick={() => setView('log')}>
          <span className="more-row-name">bake log</span>
          <span className="more-row-hint">{bakes.length} bake{bakes.length !== 1 ? 's' : ''} recorded</span>
        </button>
        <button className="more-row" onClick={() => setView('cooks')}>
          <span className="more-row-name">cooks</span>
          <span className="more-row-hint">{cooks.length} recipe workflow{cooks.length !== 1 ? 's' : ''} · timers + probe + formula</span>
        </button>
        <button className="more-row" onClick={() => setView('workflows')}>
          <span className="more-row-name">cook workflows</span>
          <span className="more-row-hint">{workflows.length} for glance · new + edit</span>
        </button>
        <button className="more-row" onClick={() => setView('note')}>
          <span className="more-row-name">kitchen note</span>
          <span className="more-row-hint">{tonightsNote ? tonightsNote.slice(0, 40) + (tonightsNote.length > 40 ? '…' : '') : 'no note'}</span>
        </button>
      </div>
      <div className="more-list" style={{ marginTop: 8 }}>
        <button className="more-row" onClick={exportLegacyData}>
          <span className="more-row-name">export old kitchen data</span>
          <span className="more-row-hint">{bakes.length} bake{bakes.length !== 1 ? 's' : ''} · {ferments.length} ferment{ferments.length !== 1 ? 's' : ''} · {formulas.length} formula{formulas.length !== 1 ? 's' : ''} → JSON</span>
        </button>
      </div>
      <div className="more-backup-section" style={{ padding: '16px 0 0' }}>
        <BackupPanel />
      </div>
    </div>
  );
}

// ─── DDT Calculator ───────────────────────────────────────────

function DdtScreen({ onBack }: { onBack: () => void }) {
  const [ddt, setDdt] = useState(24);
  const [room, setRoom] = useState(20);
  const [flour, setFlour] = useState(18);
  const [friction, setFriction] = useState(25);

  const waterTemp = ddtWaterTemp(ddt, room, flour, friction);

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onBack}>← back</button>
        <span className="more-detail-title">DDT calculator</span>
      </div>

      <div className="ddt-result">{waterTemp}°C</div>
      <div className="ddt-result-label">water temperature</div>

      <div className="ddt-inputs">
        {[
          { label: 'Desired dough temp', val: ddt, set: setDdt },
          { label: 'Room temp', val: room, set: setRoom },
          { label: 'Flour temp', val: flour, set: setFlour },
          { label: 'Friction (25 spiral, 28 hand)', val: friction, set: setFriction },
        ].map(({ label, val, set }) => (
          <div key={label} className="ddt-input-row">
            <label className="ddt-label">{label}</label>
            <input
              className="ddt-input"
              type="number"
              min="0"
              max="60"
              value={val}
              onChange={(e) => set(Math.min(60, Math.max(0, parseFloat(e.target.value) || 0)))}
            />
            <span className="ddt-unit">°C</span>
          </div>
        ))}
      </div>

      <div className="ddt-formula">
        water = DDT × 3 − room − flour − friction
      </div>
    </div>
  );
}

// ─── Convert & Substitute ─────────────────────────────────────

function ConvertScreen({ onBack }: { onBack: () => void }) {
  const [subSearch, setSubSearch] = useState('');
  const filteredSubs = SUBSTITUTIONS.filter((s) =>
    !subSearch || s.ingredient.toLowerCase().includes(subSearch.toLowerCase())
  );

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onBack}>← back</button>
        <span className="more-detail-title">convert & substitute</span>
      </div>

      <div className="convert-section-title">volume → grams</div>
      <div className="convert-table">
        {VOLUME_TO_GRAMS.map((row) => (
          <div key={row.ingredient} className="convert-row">
            <span className="convert-ing">{row.ingredient}</span>
            <span className="convert-val">{row.grams_per_cup} g / cup</span>
          </div>
        ))}
      </div>

      <div className="convert-section-title">oven temperatures</div>
      <div className="convert-table">
        {OVEN_MAP.map((row) => (
          <div key={row.celsius} className="convert-row">
            <span className="convert-ing">{row.celsius}°C</span>
            <span className="convert-val">{row.fan}° fan · {row.fahrenheit}°F · gas {row.gas}</span>
          </div>
        ))}
      </div>

      <div className="convert-section-title">substitutions</div>
      <input
        className="sub-search"
        placeholder="search…"
        value={subSearch}
        onChange={(e) => setSubSearch(e.target.value)}
      />
      <div className="subs-list">
        {filteredSubs.map((s) => (
          <div key={`${s.ingredient}-${s.substitute}`} className="sub-row">
            <div className="sub-ing">{s.ingredient}</div>
            <div className="sub-for">{s.substitute}</div>
            {s.notes && <div className="sub-notes">{s.notes}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Bake Log ────────────────────────────────────────────────

interface CrumbDraft {
  formula_id: string;
  rise: number;
  crumb: number;
  crust: number;
  flavour: number;
  ease: number;
  what_changed: string;
  notes: string;
}

function LogScreen({ bakes, formulas, onAddBake, onBack }: {
  bakes: Bake[];
  formulas: Formula[];
  onAddBake: (b: Bake) => void;
  onBack: () => void;
}) {
  const [showEntry, setShowEntry] = useState(false);
  const [photoWarning, setPhotoWarning] = useState(false);
  const [draft, setDraft] = useState<CrumbDraft>({
    formula_id: formulas[0]?.id ?? '',
    rise: 3, crumb: 3, crust: 3, flavour: 3, ease: 3,
    what_changed: '', notes: '',
  });
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const AXES: Array<{ key: keyof CrumbDraft & ('rise' | 'crumb' | 'crust' | 'flavour' | 'ease'); label: string }> = [
    { key: 'rise', label: 'rise' },
    { key: 'crumb', label: 'crumb' },
    { key: 'crust', label: 'crust' },
    { key: 'flavour', label: 'flavour' },
    { key: 'ease', label: 'ease' },
  ];

  const avg = AXES.reduce((s, a) => s + (draft[a.key] as number), 0) / AXES.length;
  const crumb_score = parseFloat((avg * 2).toFixed(1));

  // Derived insight: highest-scoring bake feeds back into the loop.
  const bestBake = bakes.reduce<Bake | null>((best, b) => {
    if (b.crumb_score == null) return best;
    if (best?.crumb_score == null || b.crumb_score > best.crumb_score) return b;
    return best;
  }, null);
  const bestFormulaName = bestBake ? formulas.find((f) => f.id === bestBake.formula_id)?.name : undefined;

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
  }

  async function submit() {
    const id = newId();
    const bake: Bake = {
      id,
      formula_id: draft.formula_id || undefined,
      baked_at: Date.now(),
      crumb_score,
      rise: draft.rise,
      crumb: draft.crumb,
      crust: draft.crust,
      flavour: draft.flavour,
      ease: draft.ease,
      what_changed: draft.what_changed || undefined,
      notes: draft.notes || undefined,
    };

    if (photoFile) {
      const dataUrl = await fileToJpegDataUrl(photoFile);
      const saved = saveBakePhoto(id, dataUrl);
      if (!saved) setPhotoWarning(true);
    }

    onAddBake(bake);
    setShowEntry(false);
    setPhotoFile(null);
    setDraft({ formula_id: formulas[0]?.id ?? '', rise: 3, crumb: 3, crust: 3, flavour: 3, ease: 3, what_changed: '', notes: '' });
  }

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onBack}>← back</button>
        <span className="more-detail-title">bake log</span>
        <button className="add-bake-btn" onClick={() => setShowEntry(true)}>+ bake</button>
      </div>

      {photoWarning && (
        <div className="photo-warn">photo not saved — storage full</div>
      )}

      {showEntry && (
        <div className="bake-entry-sheet">
          <div className="bake-entry-title">new bake</div>

          <select
            className="editor-input"
            value={draft.formula_id}
            onChange={(e) => setDraft((d) => ({ ...d, formula_id: e.target.value }))}
          >
            {formulas.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>

          {AXES.map(({ key, label }) => (
            <div key={key} className="bake-axis-row">
              <span className="bake-axis-label">{label}</span>
              <div className="bake-axis-stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    className={`star-btn${(draft[key] as number) >= n ? ' star-active' : ''}`}
                    onClick={() => setDraft((d) => ({ ...d, [key]: n }))}
                  >
                    {(draft[key] as number) >= n ? '●' : '○'}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div className="crumb-score-display">
            crumb score {crumb_score} / 10
          </div>

          <input
            className="editor-input"
            placeholder="what changed?"
            value={draft.what_changed}
            onChange={(e) => setDraft((d) => ({ ...d, what_changed: e.target.value }))}
          />
          <textarea
            className="editor-textarea"
            placeholder="notes…"
            value={draft.notes}
            onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
          />

          <label className="photo-label">
            attach photo
            <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handlePhotoChange} />
          </label>
          {photoFile && <div className="photo-selected">{photoFile.name}</div>}

          <div className="bake-entry-actions">
            <button className="ticket-btn ticket-btn-extend" onClick={() => setShowEntry(false)}>cancel</button>
            <button className="ticket-btn ticket-btn-done" onClick={() => void submit()}>save bake</button>
          </div>
        </div>
      )}

      {bestBake && (
        <div className="best-bake">
          <span className="best-bake-tag">best bake</span>
          <span className="best-bake-line">
            {bestFormulaName ?? 'Unknown'} · {bestBake.crumb_score?.toFixed(1)} / 10
            {bestBake.what_changed ? ` · ${bestBake.what_changed}` : ''}
          </span>
        </div>
      )}

      <div className="bake-list">
        {bakes.length === 0 && <div className="bake-empty">no bakes yet</div>}
        {[...bakes].reverse().map((b) => {
          const formula = formulas.find((f) => f.id === b.formula_id);
          const d = new Date(b.baked_at);
          return (
            <div key={b.id} className="bake-row">
              <div className="bake-row-top">
                <span className="bake-row-name">{formula?.name ?? 'Unknown'}</span>
                <span className="bake-row-score">{b.crumb_score?.toFixed(1) ?? '—'} / 10</span>
              </div>
              <div className="bake-row-date">{d.toLocaleDateString()}</div>
              {b.what_changed && <div className="bake-row-changed">{b.what_changed}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

async function fileToJpegDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') { reject(new Error('Bad result')); return; }
      // Re-encode as JPEG at 0.7 quality via canvas to keep under 200KB
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 800;
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d')?.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ─── Cooks (recipe workflows that carry tools) ────────────────

const PROBE_CUTS = [
  { name: 'Beef, med-rare', pull: 52 },
  { name: 'Beef, medium', pull: 60 },
  { name: 'Chicken breast', pull: 71 },
  { name: 'Pork loin', pull: 60 },
  { name: 'Lamb, med-rare', pull: 55 },
  { name: 'Salmon, just-set', pull: 48 },
];

function cookLine(cook: Cook, workflows: GlanceWorkflow[], formulas: Formula[]): string {
  const parts: string[] = [];
  if (cook.timers.length > 0) parts.push(`${cook.timers.length} timer${cook.timers.length !== 1 ? 's' : ''}`);
  if (cook.probeTargetC != null) parts.push(`probe ${cook.probeTargetC}°`);
  const workflow = cook.workflowId ? workflows.find((w) => w.id === cook.workflowId) : null;
  const formula = cook.formulaId ? formulas.find((f) => f.id === cook.formulaId) : null;
  if (workflow) parts.push(workflow.name.toLowerCase());
  if (formula) parts.push(`${formula.name.toLowerCase()} ×${cook.loaves ?? 1}`);
  return parts.join(' · ') || 'empty cook';
}

function CooksScreen({ cooks, cookRuns, activeCookId, workflows, formulas, onSave, onDelete, onBack }: {
  cooks: Cook[];
  cookRuns: CookRun[];
  activeCookId?: string;
  workflows: GlanceWorkflow[];
  formulas: Formula[];
  onSave: (cook: Cook) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}) {
  const [editing, setEditing] = useState<Cook | null>(null);

  function startNew() {
    setEditing({
      id: newId(),
      name: 'roast night',
      workflowId: workflows[0]?.id,
      timers: [{ label: 'oven', duration_s: 2700, context: 'oven' }],
      prep: [{ label: 'clear counter', when: 'before starting' }],
      formulaId: formulas[0]?.id,
      loaves: 1,
      created_at: Date.now(),
    });
  }

  if (editing) {
    return (
      <CookEditor
        cook={editing}
        workflows={workflows}
        formulas={formulas}
        onSave={(cook) => { onSave(cook); setEditing(null); }}
        onCancel={() => setEditing(null)}
      />
    );
  }

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onBack}>← back</button>
        <span className="more-detail-title">cooks</span>
        <button className="add-bake-btn" onClick={startNew}>+ cook</button>
      </div>

      <div className="more-list cook-list">
        {cooks.map((cook) => (
          <div key={cook.id} className="workflow-row">
            <button
              className="more-row workflow-row-main"
              onClick={() => setEditing({ ...cook, timers: cook.timers.map((t) => ({ ...t })) })}
            >
              <span className="more-row-name">{cook.name.toLowerCase()}{cook.id === activeCookId ? ' · active' : ''}</span>
              <span className="more-row-hint">{cookLine(cook, workflows, formulas)}</span>
            </button>
            {cooks.length > 1 && (
              <button className="workflow-del" onClick={() => onDelete(cook.id)} aria-label="delete cook">−</button>
            )}
          </div>
        ))}
      </div>

      {cookRuns.length > 0 && (
        <div className="cook-runs">
          <div className="cook-runs-label">recent cooks</div>
          {cookRuns.slice(0, 5).map((run) => (
            <div key={run.id} className="cook-run-row">
              <span className="cook-run-name">{run.cookName.toLowerCase()}</span>
              <span className="cook-run-meta">
                {run.finished_at ? new Date(run.finished_at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'in progress'}
                {run.changes ? ` · ${run.changes}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function secondsToParts(seconds: number): { hours: number; minutes: number } {
  return {
    hours: Math.floor(seconds / 3600),
    minutes: Math.round((seconds % 3600) / 60),
  };
}

function partsToSeconds(hours: number, minutes: number): number {
  return Math.max(60, (Math.max(0, hours) * 3600) + (Math.max(0, minutes) * 60));
}

function CookEditor({ cook: initial, workflows, formulas, onSave, onCancel }: {
  cook: Cook;
  workflows: GlanceWorkflow[];
  formulas: Formula[];
  onSave: (cook: Cook) => void;
  onCancel: () => void;
}) {
  const [cook, setCook] = useState<Cook>({
    ...initial,
    timers: initial.timers.map((t) => ({ ...t })),
    prep: (initial.prep ?? []).map((task) => ({ ...task })),
  });

  function updateTimer(index: number, patch: Partial<CookTimerTemplate>) {
    setCook((prev) => ({
      ...prev,
      timers: prev.timers.map((timer, i) => i === index ? { ...timer, ...patch } : timer),
    }));
  }

  function updateTimerTime(index: number, patch: Partial<{ hours: number; minutes: number }>) {
    const timer = cook.timers[index];
    if (!timer) return;
    const current = secondsToParts(timer.duration_s);
    updateTimer(index, {
      duration_s: partsToSeconds(
        patch.hours ?? current.hours,
        patch.minutes ?? current.minutes,
      ),
    });
  }

  function addTimer() {
    setCook((prev) => ({
      ...prev,
      timers: [...prev.timers, { label: 'timer', duration_s: 600 }],
    }));
  }

  function removeTimer(index: number) {
    setCook((prev) => ({ ...prev, timers: prev.timers.filter((_, i) => i !== index) }));
  }

  function updatePrep(index: number, patch: Partial<CookPrepTask>) {
    setCook((prev) => ({
      ...prev,
      prep: (prev.prep ?? []).map((task, i) => i === index ? { ...task, ...patch } : task),
    }));
  }

  function addPrep() {
    setCook((prev) => ({ ...prev, prep: [...(prev.prep ?? []), { label: 'prep task', when: '' }] }));
  }

  function removePrep(index: number) {
    setCook((prev) => ({ ...prev, prep: (prev.prep ?? []).filter((_, i) => i !== index) }));
  }

  const valid = cook.name.trim().length > 0;

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onCancel}>← back</button>
        <span className="more-detail-title">edit cook</span>
      </div>

      <div className="cook-editor">
        <label className="cook-editor-field">
          <span className="cook-editor-label">name</span>
          <input
            className="editor-input"
            value={cook.name}
            placeholder="cook name"
            onChange={(e) => setCook((prev) => ({ ...prev, name: e.target.value }))}
          />
        </label>

        <label className="cook-editor-field">
          <span className="cook-editor-label">workflow</span>
          <select
            className="editor-input"
            value={cook.workflowId ?? ''}
            onChange={(e) => setCook((prev) => ({ ...prev, workflowId: e.target.value || undefined }))}
          >
            <option value="">none</option>
            {workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}
          </select>
        </label>

        <div className="cook-editor-section">
          <div className="cook-editor-section-head">
            <span className="cook-editor-label">timers</span>
            <button type="button" className="editor-add-row" onClick={addTimer}>+ timer</button>
          </div>
          <div className="editor-rows">
            {cook.timers.map((timer, index) => {
              const time = secondsToParts(timer.duration_s);
              return (
                <div key={index} className="cook-timer-template">
                  <div className="workflow-step-top">
                    <input
                      className="editor-input editor-input-sm"
                      value={timer.label}
                      placeholder="label"
                      onChange={(e) => updateTimer(index, { label: e.target.value })}
                    />
                    <input
                      className="editor-input editor-input-xs"
                      type="number"
                      min="0"
                      value={time.hours}
                      aria-label="hours"
                      onChange={(e) => updateTimerTime(index, { hours: parseInt(e.target.value) || 0 })}
                    />
                    <span className="add-unit">h</span>
                    <input
                      className="editor-input editor-input-xs"
                      type="number"
                      min="0"
                      max="59"
                      value={time.minutes}
                      aria-label="minutes"
                      onChange={(e) => updateTimerTime(index, { minutes: parseInt(e.target.value) || 0 })}
                    />
                    <span className="add-unit">m</span>
                    <button className="editor-remove" onClick={() => removeTimer(index)}>−</button>
                  </div>
                  <input
                    className="editor-input"
                    value={timer.context ?? ''}
                    placeholder="context (oven tints heat)"
                    onChange={(e) => updateTimer(index, { context: e.target.value || undefined })}
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="cook-editor-section">
          <span className="cook-editor-label">probe</span>
          <div className="cook-editor-grid">
            <input
              className="editor-input"
              type="number"
              min="0"
              max="100"
              value={cook.probeTargetC ?? ''}
              placeholder="target °C"
              onChange={(e) => setCook((prev) => ({ ...prev, probeTargetC: e.target.value === '' ? undefined : Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) }))}
            />
            <select
              className="editor-input"
              value={cook.probeCut ?? ''}
              onChange={(e) => {
                const cut = PROBE_CUTS.find((c) => c.name === e.target.value);
                setCook((prev) => ({ ...prev, probeCut: e.target.value || undefined, probeTargetC: cut?.pull ?? prev.probeTargetC }));
              }}
            >
              <option value="">no alert cut</option>
              {PROBE_CUTS.map((cut) => <option key={cut.name} value={cut.name}>{cut.name}</option>)}
            </select>
          </div>
        </div>

        <div className="cook-editor-section">
          <span className="cook-editor-label">formula</span>
          <div className="cook-editor-grid">
            <select
              className="editor-input"
              value={cook.formulaId ?? ''}
              onChange={(e) => setCook((prev) => ({ ...prev, formulaId: e.target.value || undefined }))}
            >
              <option value="">none</option>
              {formulas.map((formula) => <option key={formula.id} value={formula.id}>{formula.name}</option>)}
            </select>
            <input
              className="editor-input"
              type="number"
              min="1"
              max="12"
              value={cook.loaves ?? 1}
              aria-label="loaves"
              onChange={(e) => setCook((prev) => ({ ...prev, loaves: Math.max(1, Math.min(12, parseInt(e.target.value) || 1)) }))}
            />
          </div>
        </div>

        <div className="cook-editor-section">
          <div className="cook-editor-section-head">
            <span className="cook-editor-label">prep list</span>
            <button type="button" className="editor-add-row" onClick={addPrep}>+ prep</button>
          </div>
          <div className="editor-rows">
            {(cook.prep ?? []).map((task, index) => (
              <div key={index} className="cook-prep-template">
                <input
                  className="editor-input"
                  value={task.label}
                  placeholder="task"
                  onChange={(e) => updatePrep(index, { label: e.target.value })}
                />
                <input
                  className="editor-input"
                  value={task.when ?? ''}
                  placeholder="when"
                  onChange={(e) => updatePrep(index, { when: e.target.value || undefined })}
                />
                <button className="editor-remove" onClick={() => removePrep(index)}>−</button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="editor-footer">
        <button className="ticket-btn ticket-btn-extend" onClick={onCancel}>cancel</button>
        <button className="ticket-btn ticket-btn-done" disabled={!valid} onClick={() => onSave({ ...cook, name: cook.name.trim(), prep: (cook.prep ?? []).filter((task) => task.label.trim().length > 0).map((task) => ({ ...task, label: task.label.trim() })) })}>save</button>
      </div>
    </div>
  );
}

// ─── Cook Workflows (Glance) ──────────────────────────────────

const KINDS: GlanceMode[] = ['rest', 'hands on', 'heat'];

function WorkflowsScreen({ workflows, onSave, onDelete, onBack }: {
  workflows: GlanceWorkflow[];
  onSave: (w: GlanceWorkflow) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}) {
  const [editing, setEditing] = useState<GlanceWorkflow | null>(null);

  function startNew() {
    setEditing({
      id: newId(),
      name: 'New workflow',
      steps: [{ word: 'Step one', mode: 'rest', line: '', time: '' }],
    });
  }

  if (editing) {
    return (
      <WorkflowEditor
        workflow={editing}
        onSave={(w) => { onSave(w); setEditing(null); }}
        onCancel={() => setEditing(null)}
      />
    );
  }

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onBack}>← back</button>
        <span className="more-detail-title">cook workflows</span>
        <button className="add-bake-btn" onClick={startNew}>+ new</button>
      </div>

      <div className="more-list">
        {workflows.map((w) => (
          <div key={w.id} className="workflow-row">
            <button className="more-row workflow-row-main" onClick={() => setEditing({ ...w, steps: w.steps.map((s) => ({ ...s })) })}>
              <span className="more-row-name">{w.name.toLowerCase()}</span>
              <span className="more-row-hint">{w.steps.length} step{w.steps.length !== 1 ? 's' : ''}</span>
            </button>
            {workflows.length > 1 && (
              <button className="workflow-del" onClick={() => onDelete(w.id)} aria-label="delete workflow">−</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WorkflowEditor({ workflow: initial, onSave, onCancel }: {
  workflow: GlanceWorkflow;
  onSave: (w: GlanceWorkflow) => void;
  onCancel: () => void;
}) {
  const [w, setW] = useState<GlanceWorkflow>({ ...initial, steps: initial.steps.map((s) => ({ ...s })) });

  function updateStep(i: number, patch: Partial<GlanceStep>) {
    setW((prev) => ({ ...prev, steps: prev.steps.map((s, idx) => idx === i ? { ...s, ...patch } : s) }));
  }
  function addStep() {
    setW((prev) => ({ ...prev, steps: [...prev.steps, { word: 'Step', mode: 'rest', line: '', time: '' }] }));
  }
  function removeStep(i: number) {
    setW((prev) => ({ ...prev, steps: prev.steps.filter((_, idx) => idx !== i) }));
  }

  const valid = w.name.trim().length > 0 && w.steps.length > 0;

  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onCancel}>← back</button>
        <span className="more-detail-title">edit workflow</span>
      </div>

      <input
        className="editor-input"
        value={w.name}
        placeholder="workflow name"
        onChange={(e) => setW((prev) => ({ ...prev, name: e.target.value }))}
      />

      <div className="editor-rows">
        {w.steps.map((s, i) => (
          <div key={i} className="workflow-step">
            <div className="workflow-step-top">
              <input
                className="editor-input editor-input-sm"
                value={s.word}
                placeholder="label"
                onChange={(e) => updateStep(i, { word: e.target.value })}
              />
              <select
                className="editor-input editor-input-xs workflow-kind"
                value={s.mode}
                onChange={(e) => updateStep(i, { mode: e.target.value as GlanceMode })}
              >
                {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <button className="editor-remove" onClick={() => removeStep(i)}>−</button>
            </div>
            <input
              className="editor-input editor-input-sm"
              value={s.line}
              placeholder="detail"
              onChange={(e) => updateStep(i, { line: e.target.value })}
            />
            <input
              className="editor-input editor-input-xs"
              value={s.time}
              placeholder="time (e.g. 40 min)"
              onChange={(e) => updateStep(i, { time: e.target.value })}
            />
          </div>
        ))}
      </div>

      <button className="editor-add-row" onClick={addStep}>+ step</button>

      <div className="editor-footer">
        <button className="ticket-btn ticket-btn-extend" onClick={onCancel}>cancel</button>
        <button className="ticket-btn ticket-btn-done" disabled={!valid} onClick={() => onSave(w)}>save</button>
      </div>
    </div>
  );
}

// ─── Kitchen Note ─────────────────────────────────────────────

function NoteScreen({ note, onChange, onBack }: { note: string; onChange: (s: string) => void; onBack: () => void }) {
  return (
    <div className="more-detail">
      <div className="more-detail-header">
        <button className="back-btn" onClick={onBack}>← back</button>
        <span className="more-detail-title">kitchen note</span>
      </div>
      <div className="note-card">
        <textarea
          className="note-textarea"
          placeholder="Salt the duck legs tonight for tomorrow. Wind the dial when the milk goes on."
          value={note}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}
