// palate. — Glance (cook mode)
// Colour is the interface. Tap anywhere to advance.
// Wake lock held while active.
//
// Modes:
//  1. Workflow mode (default): driven by GlanceWorkflow.steps.
//  2. Recipe mode: driven by RecipeVersion.steps via buildCookSteps().
//     Steps with timerSeconds spawn a Rail timer (via onAddTimer) when advanced.

import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import { createWakeLock } from '../utils/wake-lock.ts';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';
import type { GlanceMode, GlanceStep, GlanceWorkflow } from '../lib/types.ts';
import type { RecipeVersion } from '../lib/recipe-types.ts';
import { COUNTRY_LOAF_STEPS } from '../lib/store.ts';

export type { GlanceMode, GlanceStep } from '../lib/types.ts';

// Re-exported for tests and the screen itself.
export const COUNTRY_LOAF_WORKFLOW: GlanceStep[] = COUNTRY_LOAF_STEPS;

// ─── Cook step (recipe mode) ──────────────────────────────────────────────────

export interface CookStep {
  id: string;
  /** First word of the step text — used as the large-type mode word. */
  word: string;
  /** Full step text — displayed in the body line. */
  line: string;
  /** Visual palette key. */
  mode: GlanceMode;
  /** Human-readable timer duration (e.g. "20 min"), present when timerSeconds is set. */
  timeLabel?: string;
  /** Raw seconds to spawn a Rail timer when advancing past this step. */
  timerSeconds?: number;
}

/** Format seconds to a compact human label. */
function fmtSeconds(s: number): string {
  if (s >= 3600) {
    const h = s / 3600;
    return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
  }
  if (s >= 60) return `${Math.round(s / 60)} min`;
  return `${s} s`;
}

/**
 * Infer the Glance palette mode from step text using keyword heuristics.
 * heat → oven/bake/fry; hands on → mix/stir/knead/etc; rest → everything else.
 */
function detectMode(text: string): GlanceMode {
  const t = text.toLowerCase();
  if (/\b(heat|bake|roast|fry|boil|simmer|grill|broil|cook|oven|preheat|sear|toast|brown|carameli[sz]e)\b/.test(t)) {
    return 'heat';
  }
  if (/\b(mix|stir|beat|fold|knead|whisk|chop|dice|slice|add|combine|press|shape|roll|spread|toss|coat|deglaze|sauté|sautee|drizzle|season)\b/.test(t)) {
    return 'hands on';
  }
  return 'rest';
}

/**
 * Convert a RecipeVersion's steps into CookStep objects suitable for Glance.
 * Steps are ordered by sortOrder. Pure — does not mutate the version.
 */
export function buildCookSteps(version: RecipeVersion): CookStep[] {
  return version.steps
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((step) => {
      const words = step.text.trim().split(/\s+/);
      const word = words[0] ?? 'Step';
      return {
        id: step.id,
        word,
        line: step.text,
        mode: detectMode(step.text),
        timeLabel: step.timerSeconds != null ? fmtSeconds(step.timerSeconds) : undefined,
        timerSeconds: step.timerSeconds,
      };
    });
}

/**
 * Return the raw timerSeconds from a CookStep, or null if none is set.
 * Pure helper — exported for tests.
 */
export function stepTimerSeconds(step: CookStep): number | null {
  return step.timerSeconds ?? null;
}

// ─── Palette ──────────────────────────────────────────────────────────────────

type Palette = {
  bg: string;
  ink: string;
  sub: string;
  accent: string;
};

const PALETTES: Record<GlanceMode, Palette> = {
  rest: { bg: '#e9eee0', ink: '#2f4029', sub: '#5d7152', accent: '#4d6647' },
  'hands on': { bg: '#f7f3ec', ink: '#2a2118', sub: '#6b5d4f', accent: '#b85c26' },
  heat: { bg: '#c47c2b', ink: '#fdf3e3', sub: 'rgba(253,243,227,0.78)', accent: '#fdf3e3' },
};

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  stepIndex: number;
  workflowId: string;
  workflows: GlanceWorkflow[];
  shippie: ShippieIframeSdk;
  onAdvance: (nextIndex: number) => void;
  onComplete: () => void;
  onPickWorkflow?: (id: string) => void;
  onExit?: () => void;
  /**
   * When provided, Glance runs in recipe cook mode: steps come from the
   * version rather than from workflows. The workflow picker is hidden.
   */
  recipeVersion?: RecipeVersion;
  /**
   * Called when advancing past a step that has timerSeconds.
   * Signature mirrors App.addTimer.
   */
  onAddTimer?: (label: string, duration_s: number, context?: string) => void;
}

// ─── Component ───────────────────────────────────────────────────────────────

import React from 'react';

export function Glance({ stepIndex, workflowId, workflows, shippie, onAdvance, onComplete, onPickWorkflow, onExit, recipeVersion, onAddTimer }: Props) {
  // Recipe mode: use buildCookSteps; otherwise use the selected GlanceWorkflow.
  const cookSteps: CookStep[] | null = useMemo(
    () => (recipeVersion ? buildCookSteps(recipeVersion) : null),
    [recipeVersion],
  );

  // Derive the active GlanceWorkflow (only used in workflow mode)
  const active = workflows.find((w) => w.id === workflowId) ?? workflows[0];
  const workflowSteps: GlanceStep[] = active?.steps?.length ? active.steps : COUNTRY_LOAF_WORKFLOW;

  // Total step count (whichever mode we're in)
  const stepCount = cookSteps ? cookSteps.length : workflowSteps.length;
  const safeIndex = Math.min(stepIndex, Math.max(0, stepCount - 1));

  // Palette: in recipe mode, derive from CookStep.mode; in workflow mode from GlanceStep.mode
  let pal: Palette;
  let wordLabel: string;
  let lineLabel: string;
  let timeLabel: string | undefined;

  if (cookSteps) {
    const cs = cookSteps[safeIndex];
    if (!cs) {
      pal = PALETTES['rest'];
      wordLabel = 'done';
      lineLabel = '';
    } else {
      pal = PALETTES[cs.mode];
      wordLabel = cs.word;
      lineLabel = cs.line;
      timeLabel = cs.timeLabel;
    }
  } else {
    const step: GlanceStep = workflowSteps[safeIndex]!;
    pal = PALETTES[step.mode]!;
    wordLabel = step.word;
    lineLabel = step.line;
    timeLabel = step.time;
  }

  const wakeLockRef = useRef(createWakeLock());

  // Double-spawn guard: tracks step indices that have already spawned a timer.
  // Both the tappable chip AND the advance-on-tap path check-and-set this ref,
  // ensuring onAddTimer is never called twice for the same step.
  const spawnedTimerSteps = useRef<Set<number>>(new Set());

  // Local UI state: which steps have had their chip tapped (shows "✓").
  const [chippedSteps, setChippedSteps] = useState<Set<number>>(new Set());

  // Acquire wake lock on mount; release on unmount
  useEffect(() => {
    const wl = wakeLockRef.current;
    void wl.acquire();

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void wl.acquire();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void wl.release();
    };
  }, []);

  const advance = useCallback(() => {
    // Haptic
    try {
      void shippie.feel.texture('toggle');
    } catch {
      // ignore — may not be in iframe context
    }

    // In recipe mode: spawn a timer if the current step has timerSeconds.
    // Double-spawn guard: skip if this step already spawned a timer via the chip.
    if (cookSteps && onAddTimer) {
      const cs = cookSteps[safeIndex];
      if (cs?.timerSeconds != null && !spawnedTimerSteps.current.has(safeIndex)) {
        spawnedTimerSteps.current.add(safeIndex);
        onAddTimer(cs.word, cs.timerSeconds, 'cook');
      }
    }

    const next = safeIndex + 1;
    if (next >= stepCount) {
      onComplete();
    } else {
      onAdvance(next);
    }
  }, [safeIndex, stepCount, cookSteps, shippie, onAdvance, onComplete, onAddTimer]);

  // Handles tapping the tappable .glance-time chip.
  // Stops propagation (so the step does NOT advance), checks the double-spawn
  // guard, calls onAddTimer once, and records local "started" UI state.
  const handleTimerChipTap = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onAddTimer || !cookSteps) return;
    const cs = cookSteps[safeIndex];
    if (!cs || cs.timerSeconds == null) return;
    if (!spawnedTimerSteps.current.has(safeIndex)) {
      spawnedTimerSteps.current.add(safeIndex);
      onAddTimer(cs.word, cs.timerSeconds, 'cook');
      setChippedSteps((prev) => {
        const next = new Set(prev);
        next.add(safeIndex);
        return next;
      });
    }
  }, [safeIndex, cookSteps, onAddTimer]);

  const modeLabel: string = (
    cookSteps
      ? (cookSteps[safeIndex]?.mode ?? 'rest')
      : (workflowSteps[safeIndex]?.mode ?? 'rest')
  ).toUpperCase();

  return (
    <div
      className="glance-screen"
      style={{ background: pal.bg, '--glance-ink': pal.ink, '--glance-sub': pal.sub, '--glance-accent': pal.accent } as React.CSSProperties}
      onClick={advance}
    >
      <div className="glance-header">
        <span
          className="wordmark"
          style={{ color: pal.sub, cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); onExit?.(); }}
        >palate.</span>
        <div className="immersive-actions">
          <span className="glance-counter" style={{ color: pal.sub }}>
            {safeIndex + 1} / {stepCount}
          </span>
          {onExit && (
            <button
              type="button"
              className="immersive-exit"
              style={{ color: pal.sub, borderColor: pal.sub }}
              onClick={(e) => { e.stopPropagation(); onExit(); }}
            >
              {recipeVersion ? 'recipe' : 'rail'}
            </button>
          )}
        </div>
      </div>

      <div className="glance-body">
        <div className="glance-mode" style={{ color: pal.accent }}>{modeLabel}</div>
        <div className="glance-word" style={{ color: pal.ink }}>{wordLabel}</div>
        <div className="glance-line" style={{ color: pal.sub }}>{lineLabel}</div>
        {timeLabel && (() => {
          const currentCookStep = cookSteps?.[safeIndex];
          const isTappable = currentCookStep?.timerSeconds != null && !!onAddTimer;
          const isStarted = chippedSteps.has(safeIndex);
          if (isTappable) {
            return (
              <button
                type="button"
                className={`glance-time${isStarted ? ' glance-time--started' : ''}`}
                style={{ color: pal.ink }}
                aria-label={`Start ${timeLabel} timer`}
                onClick={handleTimerChipTap}
              >
                {isStarted ? `${timeLabel} ✓` : timeLabel}
              </button>
            );
          }
          return <div className="glance-time" style={{ color: pal.ink }}>{timeLabel}</div>;
        })()}

        {/* Workflow picker — only in workflow mode at step 0 */}
        {!recipeVersion && safeIndex === 0 && workflows.length > 1 && onPickWorkflow && (
          <div className="glance-picker" onClick={(e) => e.stopPropagation()}>
            {workflows.map((w) => {
              const sel = w.id === active?.id;
              return (
                <button
                  key={w.id}
                  className="glance-picker-row"
                  style={{ color: sel ? pal.ink : pal.sub, borderColor: pal.sub }}
                  onClick={(e) => { e.stopPropagation(); onPickWorkflow(w.id); }}
                >
                  {sel ? '● ' : ''}{w.name.toLowerCase()}
                </button>
              );
            })}
          </div>
        )}

        {/* Recipe name label in recipe mode */}
        {recipeVersion && (
          <div style={{ color: pal.sub, fontSize: 12, marginTop: 8, fontFamily: 'var(--font-sans)' }}>
            {recipeVersion.label}
          </div>
        )}
      </div>

      <div className="glance-footer">
        <div className="glance-dots">
          {Array.from({ length: stepCount }).map((_, i) => {
            let bg = 'transparent';
            let border = pal.sub;
            if (i < safeIndex) { bg = pal.accent; border = 'transparent'; }
            else if (i === safeIndex) { bg = pal.ink; border = 'transparent'; }
            return (
              <div
                key={i}
                className="glance-dot"
                style={{ background: bg, border: `1px solid ${border}` }}
              />
            );
          })}
        </div>
        <div className="glance-hint" style={{ color: pal.sub }}>
          {recipeVersion
            ? 'tap to advance · timers start automatically'
            : 'tap anywhere to advance · rest is green, hands-on is cream, heat is amber'}
        </div>
      </div>
    </div>
  );
}
