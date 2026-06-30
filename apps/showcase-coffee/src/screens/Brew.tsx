// Brew screen — the daily driver. Ported from lot-brew.jsx, made operational:
// the timer runs a real session and a completed pull is logged + broadcast.

import { useEffect, useRef, useState } from 'react';
import { C, F } from '../tokens.ts';
import { CUP_AXIS_LABELS, CUP_AXES, type Bag, type BrewActuals, type CupAxis, type CupScore, type Recipe } from '../types.ts';
import { bagFreshness, originLine } from '../lib/format.ts';
import { dialInAdvice } from '../lib/dialin.ts';
import { FreshnessBar } from '../components/FreshnessBar.tsx';
import { BrewArc, stepLabel, type ArcStep } from '../components/BrewArc.tsx';
import type { CupScoreDraft } from '../components/CupScoreSheet.tsx';

// ─── BrewTimer ──────────────────────────────────────────────────────────
// Timestamp-based session clock. The smooth arc sweep is driven by a
// requestAnimationFrame loop writing the `--brew-arc-offset` CSS variable
// onto the wrapper element (no React state per frame); React state commits
// only at whole-second boundaries for the numeral readout. Elapsed time is
// accumulated on pause so resume stays correct even if the parent toggles
// `running` without remounting.

interface BrewTimerProps {
  running: boolean;
  total: number;
  steps?: ArcStep[];
  onComplete: () => void;
}

function BrewTimer({ running, total, steps, onComplete }: BrewTimerProps) {
  const [elapsed, setElapsed] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const accumulatedRef = useRef(0); // ms banked from previous run segments
  const lastSecRef = useRef(-1);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!running) return;
    const startedAt = performance.now();
    let raf = 0;
    let completed = false;
    const frame = (now: number) => {
      const ms = accumulatedRef.current + (now - startedAt);
      const progress = Math.min(ms / 1000 / total, 1);
      // Per-frame visual update — a CSS variable, never React state.
      wrapRef.current?.style.setProperty('--brew-arc-offset', String(1 - progress));
      const secs = Math.min(Math.floor(ms / 1000), total);
      if (secs !== lastSecRef.current) {
        lastSecRef.current = secs;
        setElapsed(secs); // second-boundary commit for the numeral
      }
      if (progress >= 1) {
        completed = true;
        accumulatedRef.current = total * 1000;
        onCompleteRef.current();
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // Pause: bank the elapsed wall time so a resume continues correctly.
      if (!completed) accumulatedRef.current += performance.now() - startedAt;
    };
  }, [running, total]);

  return (
    <div ref={wrapRef}>
      <BrewArc
        elapsed={elapsed}
        total={total}
        label={stepLabel(elapsed, total, steps ?? [])}
        markers={(steps ?? []).map((s) => s.targetTime).join(',')}
      />
    </div>
  );
}

const METHOD_LABEL: Record<Recipe['method'], string> = {
  v60: 'V60',
  aeropress: 'AeroPress',
  chemex: 'Chemex',
  espresso: 'Espresso',
  moka: 'Moka',
  frenchpress: 'French Press',
  coldbrew: 'Cold Brew',
};

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function RecipeCard({
  recipe,
  recipes,
  onEdit,
  onSetActiveRecipe,
}: {
  recipe: Recipe;
  recipes: Recipe[];
  onEdit: (recipeId: string) => void;
  onSetActiveRecipe: (recipeId: string) => void;
}) {
  const params: Array<{ label: string; value: string }> = [
    { label: 'Dose', value: `${recipe.dose}g` },
    { label: 'Yield', value: `${recipe.yield}g` },
    { label: 'Ratio', value: recipe.ratio },
    { label: 'Grind', value: recipe.grindSetting },
    { label: 'Temp', value: `${recipe.waterTemp}°C` },
    { label: 'Time', value: formatTime(recipe.totalTime) },
  ];
  return (
    <div
      style={{
        width: '100%',
        background: C.paper,
        borderRadius: 14,
        padding: '18px 20px 20px',
        border: `1px solid ${C.tanLight}`,
        boxShadow: '0 1px 3px rgba(44,26,14,0.05), 0 6px 20px rgba(44,26,14,0.09), inset 0 0 0 1px rgba(191,169,138,0.18)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, paddingBottom: 12, borderBottom: `1px solid ${C.tanLight}` }}>
        <span style={{ fontFamily: F.sans, fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.espressoLight }}>Recipe</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {recipes.length > 1 ? (
            <select
              value={recipe.id}
              aria-label="Recipe"
              onChange={(e) => onSetActiveRecipe(e.target.value)}
              style={{
                border: `1px solid ${C.tanLight}`,
                background: C.creamDark,
                borderRadius: 7,
                color: C.espressoMid,
                fontFamily: F.mono,
                fontSize: 11,
                minHeight: 34,
                padding: '0 8px',
              }}
            >
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>{METHOD_LABEL[r.method]} · {r.ratio}</option>
              ))}
            </select>
          ) : (
            <span style={{ fontFamily: F.mono, fontSize: 10, color: C.espressoLight, letterSpacing: '0.04em' }}>{METHOD_LABEL[recipe.method]}</span>
          )}
          <button
            type="button"
            className="tap-target"
            onClick={() => onEdit(recipe.id)}
            style={{ background: 'none', border: 'none', color: C.terracotta, fontFamily: F.sans, fontSize: 12, minHeight: 34, padding: '0 2px', cursor: 'pointer' }}
          >
            Edit
          </button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', rowGap: 18, columnGap: 8 }}>
        {params.map(({ label, value }) => (
          <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontFamily: F.sans, fontSize: 9, letterSpacing: '0.09em', textTransform: 'uppercase', color: C.espressoLight }}>{label}</span>
            <span style={{ fontFamily: F.mono, fontSize: 20, fontWeight: 400, color: C.espresso, lineHeight: 1 }}>{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export interface BrewScreenProps {
  bag: Bag;
  recipe: Recipe | undefined;
  recipes: Recipe[];
  lastScore?: CupScore;
  onLogBrew: (seconds: number, actuals?: BrewActuals) => string | undefined;
  onLogCup: () => void;
  onSaveCupScore: (draft: CupScoreDraft, brewLogId: string) => void;
  onSwitchBag: () => void;
  onCreateRecipe: () => void;
  onEditRecipe: (recipeId: string) => void;
  onSetActiveRecipe: (recipeId: string) => void;
  onSaveRecipeTweak: (actuals: BrewActuals) => void;
}

export function BrewScreen({
  bag,
  recipe,
  recipes,
  lastScore,
  onLogBrew,
  onLogCup,
  onSaveCupScore,
  onSwitchBag,
  onCreateRecipe,
  onEditRecipe,
  onSetActiveRecipe,
  onSaveRecipeTweak,
}: BrewScreenProps) {
  const brewTime = recipe?.totalTime ?? 28;
  // "It learns your taste" — surface last cup + one concrete tweak before brewing.
  const lastAdvice = lastScore
    ? dialInAdvice({
        brightness: lastScore.brightness,
        body: lastScore.body,
        sweetness: lastScore.sweetness,
        complexity: lastScore.complexity,
        clean: lastScore.clean,
      })
    : null;
  const [brewing, setBrewing] = useState(false);
  const [done, setDone] = useState(false);
  const [justLoggedBrewId, setJustLoggedBrewId] = useState<string | null>(null);
  const [actuals, setActuals] = useState<BrewActuals>(() => ({
    dose: recipe?.dose,
    yield: recipe?.yield,
    grindSetting: recipe?.grindSetting,
    waterTemp: recipe?.waterTemp,
    notes: '',
  }));

  const f = bagFreshness(bag);
  const showTimer = brewing || done || justLoggedBrewId != null;

  useEffect(() => {
    setActuals({
      dose: recipe?.dose,
      yield: recipe?.yield,
      grindSetting: recipe?.grindSetting,
      waterTemp: recipe?.waterTemp,
      notes: '',
    });
  }, [recipe?.id, recipe?.dose, recipe?.yield, recipe?.grindSetting, recipe?.waterTemp]);

  const start = () => {
    setJustLoggedBrewId(null);
    setDone(false);
    setBrewing(true);
  };
  const stop = () => setBrewing(false);
  const reset = () => {
    setBrewing(false);
    setDone(false);
    setJustLoggedBrewId(null);
  };
  const logBrew = () => {
    // The session only becomes loggable once the timer ran to completion,
    // at which point elapsed === brewTime.
    const brewId = onLogBrew(brewTime, actuals);
    if (!brewId) {
      reset();
      return;
    }
    setBrewing(false);
    setDone(false);
    setJustLoggedBrewId(brewId);
  };

  return (
    <div className="brew-screen">
      <div className="brew-mark" style={{ fontFamily: F.mono, fontSize: 12, color: C.tan, letterSpacing: '0.16em' }}>lot.</div>

      <div className="brew-cols">
        <div className="brew-context">
          <h1 style={{ fontFamily: F.serif, fontSize: 33, fontWeight: 600, color: C.espresso, lineHeight: 1.1, marginBottom: 5 }}>{bag.name}</h1>
          <div style={{ fontFamily: F.sans, fontSize: 11, letterSpacing: '0.09em', textTransform: 'uppercase', color: C.espressoMid, marginBottom: 5 }}>{bag.roasterName}</div>
          <div style={{ fontFamily: F.sans, fontSize: 13, color: C.espressoLight, fontStyle: 'italic', marginBottom: 18 }}>{originLine(bag)}</div>
          <FreshnessBar day={f.barDay} window={f.window} label={f.displayLabel} explain={f.explain} />
          <div className="brew-action-line">{f.action}</div>
        </div>

        <div className="brew-divider" style={{ background: C.tanLight }} />

        <div className="brew-instrument">
      <div style={{ marginBottom: 22, display: 'flex', justifyContent: 'center' }}>
        {!showTimer ? (
          recipe ? (
            <RecipeCard recipe={recipe} recipes={recipes} onEdit={onEditRecipe} onSetActiveRecipe={onSetActiveRecipe} />
          ) : (
            <NoRecipe onCreate={onCreateRecipe} />
          )
        ) : justLoggedBrewId ? (
          <ScoreRibbon
            onSave={(draft) => {
              onSaveCupScore(draft, justLoggedBrewId);
              reset();
            }}
            onSkip={reset}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '6px 0' }}>
            <BrewTimer
              running={brewing}
              total={brewTime}
              steps={recipe?.steps}
              onComplete={() => {
                setBrewing(false);
                setDone(true);
              }}
            />
            {done && (
              <div style={{ marginTop: 4, fontFamily: F.serif, fontStyle: 'italic', fontSize: 15, color: C.sage, letterSpacing: '0.01em' }}>
                Pull complete.
              </div>
            )}
          </div>
        )}
      </div>

      {!showTimer && recipe && (
        <div>
          {lastAdvice && (
            <div style={{ marginBottom: 14, padding: '11px 14px', borderRadius: 10, background: 'rgba(107,140,110,0.06)', border: `1px solid ${C.tanLight}` }}>
              <div style={{ fontFamily: F.sans, fontSize: 10, letterSpacing: '0.09em', textTransform: 'uppercase', color: C.espressoLight, marginBottom: 3 }}>last cup · {lastAdvice.title}</div>
              <div style={{ fontFamily: F.sans, fontSize: 13, color: C.espressoMid, lineHeight: 1.5 }}>{lastAdvice.detail}</div>
            </div>
          )}
          <button
            type="button"
            onClick={start}
            style={{
              width: '100%',
              height: 44,
              borderRadius: 7,
              background: 'rgba(196,99,58,0.05)',
              color: C.terracotta,
              border: '1px solid rgba(196,99,58,0.55)',
              fontFamily: F.serif,
              fontSize: 15,
              fontStyle: 'italic',
              fontWeight: 500,
              letterSpacing: '0.08em',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <span>Start Brew</span>
            <span style={{ fontSize: 11, opacity: 0.5, fontStyle: 'normal', fontFamily: F.mono }}>{brewTime}s</span>
          </button>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="tap-target" onClick={onLogCup} style={{ background: 'rgba(255,255,255,0.34)', border: `1px solid ${C.tanLight}`, borderRadius: 999, minHeight: 36, padding: '0 14px', fontFamily: F.sans, fontSize: 12, color: C.espressoMid, cursor: 'pointer' }}>
              Log a cup
            </button>
            <button type="button" className="tap-target" onClick={onSwitchBag} style={{ background: 'rgba(255,255,255,0.34)', border: `1px solid ${C.tanLight}`, borderRadius: 999, minHeight: 36, padding: '0 14px', fontFamily: F.sans, fontSize: 12, color: C.espressoMid, cursor: 'pointer' }}>
              Switch bag
            </button>
          </div>
        </div>
      )}

      {showTimer && !justLoggedBrewId && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          {brewing && (
            <button
              type="button"
              onClick={stop}
              style={{ background: 'none', border: `1px solid ${C.tanLight}`, borderRadius: 7, padding: '9px 32px', minHeight: 44, fontFamily: F.sans, fontSize: 12, color: C.espressoLight, letterSpacing: '0.06em', cursor: 'pointer' }}
            >
              End pull
            </button>
          )}
          {done && (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <ActualsStrip recipe={recipe} actuals={actuals} onChange={setActuals} onSaveRecipeTweak={onSaveRecipeTweak} />
              <button
                type="button"
                onClick={logBrew}
                style={{
                  width: '100%',
                  height: 44,
                  borderRadius: 7,
                  background: 'rgba(107,140,110,0.06)',
                  color: C.sage,
                  border: '1px solid rgba(107,140,110,0.5)',
                  fontFamily: F.serif,
                  fontSize: 15,
                  fontStyle: 'italic',
                  fontWeight: 500,
                  letterSpacing: '0.08em',
                  cursor: 'pointer',
                }}
              >
                Log this brew
              </button>
              <button type="button" onClick={reset} style={{ background: 'none', border: 'none', fontFamily: F.sans, fontSize: 12, color: C.espressoLight, textAlign: 'center', cursor: 'pointer', minHeight: 44 }}>
                ← Back to recipe
              </button>
            </div>
          )}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}

const START_SCORE: Record<CupAxis, number> = { brightness: 6, body: 6, sweetness: 6, complexity: 6, clean: 6 };

function ScoreRibbon({ onSave, onSkip }: { onSave: (draft: CupScoreDraft) => void; onSkip: () => void }) {
  const [axes, setAxes] = useState<Record<CupAxis, number>>(START_SCORE);
  const advice = dialInAdvice(axes);

  return (
    <div className="score-ribbon" aria-label="Score this brew">
      <div className="score-ribbon-head">
        <span>brew logged</span>
        <strong>How did it cup?</strong>
      </div>
      <div className="score-ribbon-axes">
        {CUP_AXES.map((axis) => (
          <label key={axis} className="score-ribbon-axis">
            <span>{CUP_AXIS_LABELS[axis]}</span>
            <b>{axes[axis]}</b>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={axes[axis]}
              onChange={(e) => setAxes((prev) => ({ ...prev, [axis]: Number(e.target.value) }))}
            />
          </label>
        ))}
      </div>
      <div className="score-ribbon-advice">
        <span>{advice.title}</span>
        <p>{advice.detail}</p>
      </div>
      <button type="button" className="score-ribbon-save" onClick={() => onSave({ axes, tasteNotes: [], publish: false, shareToExplore: false })}>
        Save score
      </button>
      <button type="button" className="score-ribbon-skip" onClick={onSkip}>
        Score later
      </button>
    </div>
  );
}

function ActualsStrip({
  recipe,
  actuals,
  onChange,
  onSaveRecipeTweak,
}: {
  recipe?: Recipe;
  actuals: BrewActuals;
  onChange: (actuals: BrewActuals) => void;
  onSaveRecipeTweak: (actuals: BrewActuals) => void;
}) {
  const patch = (next: Partial<BrewActuals>) => onChange({ ...actuals, ...next });
  return (
    <div className="brew-actuals">
      <div className="brew-actuals-head">actuals</div>
      <div className="brew-actuals-grid">
        <label>
          <span>dose</span>
          <input type="number" min={1} value={actuals.dose ?? recipe?.dose ?? ''} onChange={(e) => patch({ dose: parseFloat(e.target.value) || undefined })} />
        </label>
        <label>
          <span>yield</span>
          <input type="number" min={1} value={actuals.yield ?? recipe?.yield ?? ''} onChange={(e) => patch({ yield: parseFloat(e.target.value) || undefined })} />
        </label>
        <label>
          <span>temp</span>
          <input type="number" min={70} max={100} value={actuals.waterTemp ?? recipe?.waterTemp ?? ''} onChange={(e) => patch({ waterTemp: parseFloat(e.target.value) || undefined })} />
        </label>
        <label>
          <span>grind</span>
          <input value={actuals.grindSetting ?? recipe?.grindSetting ?? ''} onChange={(e) => patch({ grindSetting: e.target.value || undefined })} />
        </label>
      </div>
      <input className="brew-actuals-note" value={actuals.notes ?? ''} placeholder="what changed?" onChange={(e) => patch({ notes: e.target.value || undefined })} />
      <button type="button" className="brew-actuals-save" onClick={() => onSaveRecipeTweak(actuals)}>
        save as recipe tweak
      </button>
    </div>
  );
}

function NoRecipe({ onCreate }: { onCreate: () => void }) {
  return (
    <div
      style={{
        width: '100%',
        background: C.paper,
        borderRadius: 14,
        padding: '26px 20px',
        border: `1px dashed ${C.tan}`,
        textAlign: 'center',
      }}
    >
      <div style={{ fontFamily: F.serif, fontStyle: 'italic', fontSize: 17, color: C.espressoMid, marginBottom: 6 }}>No recipe yet</div>
      <div style={{ fontFamily: F.sans, fontSize: 12, color: C.espressoLight, marginBottom: 16, lineHeight: 1.6 }}>
        Dial in a starting point and tweak it as you brew.
      </div>
      <button
        type="button"
        onClick={onCreate}
        style={{ fontFamily: F.sans, fontSize: 13, color: C.terracotta, background: 'rgba(196,99,58,0.06)', border: '1px solid rgba(196,99,58,0.5)', borderRadius: 8, padding: '9px 18px', minHeight: 44, cursor: 'pointer' }}
      >
        Dial in a recipe
      </button>
    </div>
  );
}
