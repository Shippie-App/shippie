/**
 * SessionComplete — dc screen 09 "Session complete · keepsake" exact match.
 *
 * Bottom-sheet over dimmed session background.
 * - Grab handle
 * - Serif "Work done."
 * - 2×2 stat grid:
 *   LIFT: kg moved / sets / min / exercises (from buildSessionSummary)
 *   CARDIO: distance / time / avg pace / laps|zone
 * - Green PR card when a PR was set ("Squat 102.5 kg × 5 — new rep record")
 * - Buttons: Share / View history / orange Done
 *
 * Replaces/extends the old SessionSummaryModal so both lift and cardio finishes route here.
 */
import { useEffect, useRef, useState } from 'react';
import type { SessionSummary } from '../lib/session-summary.ts';
import { buildShareText } from '../lib/session-summary.ts';
import { useEscapeKey } from '../lib/use-escape-key.ts';
import type { CardioSessionResult } from '../state/lift-state.tsx';

// ─── Cardio summary adapter ─────────────────────────────────────────────────

export interface CardioStats {
  /** Distance in km (formatted string), e.g. "4.81" or "—" for mobility */
  distanceKm: string;
  /** Duration as "mm:ss" */
  duration: string;
  /** Avg pace as "m:ss /km" or "—" for mobility */
  pace: string;
  /** Laps, sets, or zone label */
  lapsOrZone: string;
  lapsOrZoneLabel: string;
}

function fmtTimeMSS(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtPace(secsPerKm: number): string {
  if (!secsPerKm || !isFinite(secsPerKm) || secsPerKm <= 0) return '—';
  const m = Math.floor(secsPerKm / 60);
  const s = Math.round(secsPerKm % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function buildCardioStats(result: CardioSessionResult): CardioStats {
  const distKm = result.distanceM / 1000;
  const hasDistance = result.distanceM > 0;
  const pace = result.avgPaceSecsPerKm ? fmtPace(result.avgPaceSecsPerKm) : '—';

  let lapsOrZone = '—';
  let lapsOrZoneLabel = 'laps';
  if (result.modality === 'swim') {
    lapsOrZone = String(result.laps ?? 0);
    lapsOrZoneLabel = 'laps';
  } else if (result.modality === 'ride') {
    lapsOrZone = 'Z2';
    lapsOrZoneLabel = 'zone';
  } else if (result.modality === 'mobility' || result.modality === 'walk') {
    lapsOrZone = String(result.laps ?? 0);
    lapsOrZoneLabel = 'sets';
  } else {
    // run
    lapsOrZone = String(result.laps ?? 0);
    lapsOrZoneLabel = 'splits';
  }

  return {
    distanceKm: hasDistance ? distKm.toFixed(2) : '—',
    duration: fmtTimeMSS(result.durationS),
    pace,
    lapsOrZone,
    lapsOrZoneLabel,
  };
}

// ─── Cardio share text ───────────────────────────────────────────────────────

export function buildCardioShareText(result: CardioSessionResult): string {
  const distKm = result.distanceM > 0 ? (result.distanceM / 1000).toFixed(2) + ' km' : '';
  const dur = fmtTimeMSS(result.durationS);
  const pace = result.avgPaceSecsPerKm ? `${fmtPace(result.avgPaceSecsPerKm)} /km` : '';
  const parts = [result.modality.charAt(0).toUpperCase() + result.modality.slice(1) + ' session'];
  if (distKm) parts.push(distKm);
  parts.push(dur);
  if (pace) parts.push(pace);
  parts.push('— logged in Lift');
  return parts.join(' · ');
}

// ─── Props ───────────────────────────────────────────────────────────────────

type CompleteMode =
  | { kind: 'lift'; summary: SessionSummary }
  | { kind: 'cardio'; result: CardioSessionResult };

interface Props {
  mode: CompleteMode;
  onDone: () => void;
  onViewHistory: () => void;
  /** Optional: last active exercise name for the dimmed background peek text */
  lastExerciseName?: string;
}

// ─── SessionComplete component ───────────────────────────────────────────────

export function SessionComplete({ mode, onDone, onViewHistory, lastExerciseName }: Props) {
  const [copied, setCopied] = useState(false);
  const doneRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    doneRef.current?.focus();
  }, []);

  useEscapeKey(onDone);

  // Build stat grid data
  const statGrid =
    mode.kind === 'lift'
      ? [
          { value: mode.summary.totalTonnage.toLocaleString(), label: `${mode.summary.unit} moved` },
          { value: String(mode.summary.setCount), label: 'sets' },
          { value: String(mode.summary.durationMinutes), label: 'min' },
          { value: String(mode.summary.exerciseCount), label: 'exercises' },
        ]
      : (() => {
          const cs = buildCardioStats(mode.result);
          const mod = mode.result.modality;
          if (mod === 'mobility' || mod === 'walk') {
            return [
              { value: cs.duration, label: 'time' },
              { value: String(mode.result.laps ?? 0), label: cs.lapsOrZoneLabel },
              { value: cs.pace, label: '/km pace' },
              { value: '—', label: 'zone' },
            ];
          }
          return [
            { value: cs.distanceKm + (cs.distanceKm !== '—' ? ' km' : ''), label: 'distance' },
            { value: cs.duration, label: 'time' },
            { value: cs.pace, label: '/km pace' },
            { value: cs.lapsOrZone, label: cs.lapsOrZoneLabel },
          ];
        })();

  // PR(s) — only applicable for lift
  const prs = mode.kind === 'lift' ? mode.summary.prs : [];

  async function handleShare() {
    const text =
      mode.kind === 'lift'
        ? buildShareText(mode.summary)
        : buildCardioShareText(mode.result);

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // cancelled or failed
      }
    }
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // silent
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Session complete"
      onClick={onDone}
    >
      {/* Background peek (dimmed previous session look — dc exact) */}
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'var(--lift-bg)',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}>
        {/* Peeking session content at top */}
        <div style={{ padding: '20px 20px 0', opacity: 0.3 }}>
          <div style={{ font: '600 22px/1.1 var(--lift-serif)', color: 'var(--lift-text)', marginBottom: 4 }}>
            {lastExerciseName ?? (mode.kind === 'lift' ? 'Last exercise' : mode.result.modality.charAt(0).toUpperCase() + mode.result.modality.slice(1))}
          </div>
          {mode.kind === 'lift' ? (
            <div style={{ font: '400 12px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>
              {mode.summary.setCount} sets complete · {mode.summary.exerciseCount} exercises
            </div>
          ) : (
            <div style={{ font: '400 12px/1 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>
              {(mode.result.distanceM / 1000).toFixed(2)} km · {fmtTimeMSS(mode.result.durationS)}
            </div>
          )}
          <div style={{ marginTop: 24, display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ font: '700 60px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>
              {mode.kind === 'lift'
                ? (mode.summary.totalTonnage > 0 ? mode.summary.totalTonnage.toLocaleString() : 'BW')
                : (mode.result.distanceM > 0 ? (mode.result.distanceM / 1000).toFixed(1) : fmtTimeMSS(mode.result.durationS))}
            </span>
            {mode.kind === 'lift' && (
              <span style={{ font: '400 16px/1 var(--lift-mono)', color: 'var(--lift-text-muted)' }}>
                {mode.summary.unit}
              </span>
            )}
          </div>
        </div>
        {/* Dim gradient */}
        <div style={{
          position: 'absolute',
          top: 180,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'linear-gradient(to bottom, transparent, var(--lift-bg) 60%)',
        }} />
      </div>

      {/* Bottom sheet */}
      <div
        style={{
          position: 'relative',
          background: 'var(--lift-surface)',
          borderRadius: '28px 28px 0 0',
          padding: '12px 24px 36px',
          zIndex: 1,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Handle */}
        <div style={{
          width: 36, height: 4,
          background: 'var(--lift-line-soft)',
          borderRadius: 2,
          margin: '0 auto 20px',
        }} />

        {/* Headline — honest + quiet; celebrates a PR session when there is one
            (uses the computed summary headline for lifts; cardio stays calm). */}
        <div style={{
          font: '600 30px/1.1 var(--lift-serif)',
          color: 'var(--lift-text)',
          marginBottom: 20,
        }}>
          {mode.kind === 'lift' ? mode.summary.headline : 'Work done.'}
        </div>

        {/* 2×2 stat grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 1,
          background: 'var(--lift-border)',
          borderRadius: 16,
          overflow: 'hidden',
          marginBottom: 16,
        }}>
          {statGrid.map((stat, i) => (
            <div
              key={i}
              style={{
                background: 'var(--lift-surface-2)',
                padding: '16px 18px',
              }}
            >
              <div style={{
                font: '700 28px/1 var(--lift-mono)',
                color: 'var(--lift-text)',
                wordBreak: 'break-all',
              }}>
                {stat.value}
              </div>
              <div style={{
                font: '400 10px/1 var(--lift-sans)',
                color: 'var(--lift-text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '.1em',
                marginTop: 4,
              }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>

        {/* PR badge — only when PRs exist */}
        {prs.map((pr, i) => (
          <div
            key={i}
            style={{
              background: 'var(--lift-surface-2)',
              border: '1px solid var(--lift-good)',
              borderRadius: 11,
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 16,
            }}
          >
            <div style={{
              width: 6, height: 6,
              borderRadius: '50%',
              background: 'var(--lift-good)',
              flexShrink: 0,
            }} />
            <div>
              <div style={{ font: '500 12px/1 var(--lift-sans)', color: 'var(--lift-good)' }}>
                {pr.exerciseName} {pr.weight} {pr.unit} × {pr.reps} — new rep record
              </div>
              <div style={{ font: '400 11px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 3 }}>
                {pr.kind === 'rep-range' ? 'Best in this rep range' : 'Personal best'}
              </div>
            </div>
          </div>
        ))}

        {/* Share + View history row */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => void handleShare()}
            style={{
              flex: 1,
              height: 48,
              background: 'var(--lift-surface)',
              border: '1px solid var(--lift-line-soft)',
              borderRadius: 13,
              font: '500 13px/1 var(--lift-sans)',
              color: 'var(--lift-text-soft)',
              cursor: 'pointer',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            {copied ? 'Copied ✓' : 'Share'}
          </button>
          <button
            type="button"
            onClick={onViewHistory}
            style={{
              flex: 1,
              height: 48,
              background: 'var(--lift-surface)',
              border: '1px solid var(--lift-line-soft)',
              borderRadius: 13,
              font: '500 13px/1 var(--lift-sans)',
              color: 'var(--lift-text-soft)',
              cursor: 'pointer',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            View history
          </button>
        </div>

        {/* Done — accent orange */}
        <button
          ref={doneRef}
          type="button"
          onClick={onDone}
          style={{
            width: '100%',
            height: 52,
            background: 'var(--lift-accent)',
            border: 'none',
            borderRadius: 13,
            font: '600 15px/1 var(--lift-sans)',
            color: '#fff',
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          Done
        </button>
      </div>
    </div>
  );
}
