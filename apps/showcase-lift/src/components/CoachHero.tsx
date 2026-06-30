/**
 * CoachHero — the single coach-led hero on Today.
 *
 * Absorbs the readiness indicator, the deterministic coach note, and the
 * morning adaptation decision (inline, not a covering overlay) into one
 * unified card. Prescription + single CTA follow.
 *
 * DESIGN RULES:
 *   - Only --lift-* tokens + IBM Plex + existing component styles.
 *   - Adaptation Accept / Keep-original callbacks MUST remain wired — showing
 *     the decision without the action is a silent regression.
 *   - The component renders the view-model only; all logic lives in
 *     lib/coach-hero.ts (pure, tested).
 */

import { CoachRead } from './CoachRead.tsx';
import { LiftIcon, RunIcon, SwimIcon, MobilityIcon } from './icons.tsx';
import type { CoachHeroViewModel } from '../lib/coach-hero.ts';
import type { Modality } from '../engine/types.ts';

// ─── Props ─────────────────────────────────────────────────────────────────

interface CoachHeroProps {
  vm: CoachHeroViewModel;
  /** Whether the AI rephrase toggle is on (forwarded to CoachRead). */
  aiEnabled: boolean;
  /** CTA click handler — provided by Today.tsx (has session / prescription logic). */
  onAction: () => void;
  /** Called when the user accepts the adaptation — MUST call lift.acceptAdaptation(). */
  onAcceptAdaptation: () => void;
  /** Called when the user keeps their original plan — MUST call lift.revertAdaptation(). */
  onKeepOriginalAdaptation: () => void;
}

// ─── Band colors (matches Today.tsx ReadinessRing palette) ─────────────────

const BAND_COLORS: Record<string, string> = {
  primed: 'var(--lift-good)',
  ready: 'var(--lift-swim)',
  hold: 'var(--lift-run)',
  caution: 'var(--lift-bad)',
  unknown: 'var(--lift-border)',
};

const BAND_LABELS: Record<string, string> = {
  primed: 'PRIMED',
  ready: 'READY',
  hold: 'HOLD',
  caution: 'CAUTION',
  unknown: '—',
};

// ─── Tiny sport glyph (inline in prescription row) ─────────────────────────

function ModalityGlyph({ modality, size = 20 }: { modality: Modality; size?: number }) {
  const COLOR: Record<string, string> = {
    lift: 'var(--lift-accent)',
    run: 'var(--lift-run)',
    swim: 'var(--lift-swim)',
    mobility: 'var(--lift-mobility)',
    ride: 'var(--lift-ride)',
    walk: 'var(--lift-run)',
  };
  const color = COLOR[modality] ?? 'var(--lift-accent)';
  return (
    <div style={{
      width: 40,
      height: 40,
      background: 'var(--lift-surface-2)',
      borderRadius: 10,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    }}>
      {modality === 'lift' ? <LiftIcon size={size} color={color} /> :
       modality === 'run' || modality === 'walk' ? <RunIcon size={14} color={color} /> :
       modality === 'swim' ? <SwimIcon size={14} color={color} /> :
       modality === 'mobility' ? <MobilityIcon size={12} color={color} /> :
       <div style={{ width: 8, height: 2, background: color, borderRadius: 1 }} />}
    </div>
  );
}

// ─── Format adaptation load delta ──────────────────────────────────────────

function fmtLoadPct(val: number | null | undefined): string | null {
  if (val == null) return null;
  const pct = Math.round(Math.abs(val) * 100);
  return `${val >= 0 ? '+' : '−'}${pct}%`;
}

// ─── CoachHero ──────────────────────────────────────────────────────────────

export function CoachHero({
  vm,
  aiEnabled,
  onAction,
  onAcceptAdaptation,
  onKeepOriginalAdaptation,
}: CoachHeroProps) {
  const { readinessBand, readinessScore, adaptation, prescription, action } = vm;

  const bandColor = BAND_COLORS[readinessBand] ?? 'var(--lift-border)';
  const bandLabel = BAND_LABELS[readinessBand] ?? '—';
  const displayScore = readinessScore !== null ? String(readinessScore) : '—';

  const isCompleted = action.kind === 'completed';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>

      {/* ── Card ── */}
      <div style={{
        background: 'var(--lift-surface)',
        border: '1px solid var(--lift-border)',
        borderRadius: 18,
        padding: 20,
        display: 'flex',
        flexDirection: 'column',
        gap: 0,
      }}>

        {/* Card header: eyebrow + readiness pill */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          marginBottom: 14,
        }}>
          <div style={{
            font: '500 10px/1 var(--lift-sans)',
            color: 'var(--lift-accent)',
            textTransform: 'uppercase',
            letterSpacing: '.16em',
          }}>
            COACH · TODAY'S CALL
          </div>
          {/* Compact readiness badge: score + band */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            background: 'var(--lift-surface-2)',
            border: `1.5px solid ${bandColor}`,
            borderRadius: 999,
            padding: '3px 8px 3px 6px',
          }}>
            <div style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: bandColor,
              flexShrink: 0,
            }} />
            <span style={{
              font: '600 11px/1 var(--lift-mono)',
              color: 'var(--lift-text)',
            }}>
              {displayScore}
            </span>
            <span style={{
              font: '500 9px/1 var(--lift-sans)',
              color: bandColor,
              textTransform: 'uppercase',
              letterSpacing: '.12em',
            }}>
              {bandLabel}
            </span>
          </div>
        </div>

        {/* Coach read — deterministic training-assistance note */}
        <CoachRead
          aiEnabled={aiEnabled}
          exerciseName={prescription?.title ?? 'today'}
          loadBand={null}
          progression={null}
          recommendDeload={false}
          lastScheme={null}
        />

        {/* ── Inline adaptation decision ── */}
        {adaptation && (
          <div style={{
            marginTop: 10,
            background: 'var(--lift-surface-2)',
            borderRadius: 12,
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}>
            {/* Eyebrow */}
            <div style={{
              font: '600 9px/1 var(--lift-sans)',
              color: 'var(--lift-text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '.14em',
            }}>
              COACH · THIS MORNING
            </div>

            {/* Headline */}
            <div style={{
              font: '600 15px/1.2 var(--lift-sans)',
              color: 'var(--lift-text)',
            }}>
              {adaptation.headline}
            </div>

            {/* Reason */}
            <p style={{
              font: '400 13px/1.45 var(--lift-sans)',
              color: 'var(--lift-text-soft)',
              margin: 0,
            }}>
              {adaptation.reason}
            </p>

            {/* Before → Now (if available) */}
            {adaptation.before != null && adaptation.now != null && (
              <div style={{
                display: 'flex',
                gap: 12,
                alignItems: 'center',
                background: 'var(--lift-surface)',
                borderRadius: 8,
                padding: '10px 12px',
              }}>
                <div style={{ textAlign: 'center', flex: 1 }}>
                  <div style={{ font: '500 9px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', textTransform: 'uppercase', letterSpacing: '.12em', marginBottom: 4 }}>BEFORE</div>
                  <div style={{ font: '500 13px/1 var(--lift-sans)', color: 'var(--lift-text-soft)' }}>{adaptation.before}</div>
                </div>
                <div style={{ font: '400 16px var(--lift-sans)', color: 'var(--lift-text-muted)' }}>→</div>
                <div style={{ textAlign: 'center', flex: 1 }}>
                  <div style={{ font: '500 9px/1 var(--lift-sans)', color: 'var(--lift-accent)', textTransform: 'uppercase', letterSpacing: '.12em', marginBottom: 4 }}>NOW</div>
                  <div style={{ font: '600 13px/1 var(--lift-sans)', color: 'var(--lift-text)' }}>{adaptation.now}</div>
                </div>
              </div>
            )}

            {/* WHY stat row */}
            {(adaptation.why.sevenDayLoadPct != null ||
              adaptation.why.readiness != null ||
              adaptation.why.deloadNote != null) && (
              <div style={{
                display: 'flex',
                gap: 14,
                padding: '8px 0 0',
                borderTop: '1px solid var(--lift-border)',
              }}>
                {(() => {
                  const loadStr = fmtLoadPct(adaptation.why.sevenDayLoadPct);
                  const readinessVal = adaptation.why.readiness != null
                    ? Math.round(adaptation.why.readiness)
                    : null;
                  return (
                    <>
                      {loadStr && (
                        <div style={{ textAlign: 'center' }}>
                          <div style={{ font: '700 14px/1 var(--lift-mono)', color: 'var(--lift-bad)' }}>{loadStr}</div>
                          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 3 }}>7-day load</div>
                        </div>
                      )}
                      {readinessVal != null && (
                        <div style={{ textAlign: 'center' }}>
                          <div style={{ font: '700 14px/1 var(--lift-mono)', color: 'var(--lift-text)' }}>{readinessVal}</div>
                          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 3 }}>readiness</div>
                        </div>
                      )}
                      {adaptation.why.deloadNote && (
                        <div style={{ textAlign: 'center' }}>
                          <div style={{ font: '700 14px/1 var(--lift-mono)', color: 'var(--lift-text-muted)' }}>wk 4</div>
                          <div style={{ font: '400 10px/1 var(--lift-sans)', color: 'var(--lift-text-muted)', marginTop: 3 }}>deload stays</div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* CRITICAL: Adaptation action buttons — must call lift.acceptAdaptation() / revertAdaptation() */}
            <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
              <button
                type="button"
                className="lift-adaptation__btn-secondary"
                style={{ flex: 1, fontSize: 13 }}
                onClick={onKeepOriginalAdaptation}
              >
                Keep my original
              </button>
              <button
                type="button"
                className="lift-adaptation__btn-primary"
                style={{ flex: 1, fontSize: 13 }}
                onClick={onAcceptAdaptation}
              >
                Sounds right
              </button>
            </div>
          </div>
        )}

        {/* Divider */}
        <div style={{ height: 1, background: 'var(--lift-border)', margin: '14px 0' }} />

        {/* Prescription row */}
        {prescription ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <ModalityGlyph modality={prescription.modality} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ font: '600 14px/1.2 var(--lift-sans)', color: 'var(--lift-text)' }}>
                {prescription.title}
              </div>
              {prescription.detail ? (
                <div style={{
                  font: '400 12px/1.3 var(--lift-sans)',
                  color: 'var(--lift-text-muted)',
                  marginTop: 3,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}>
                  {prescription.detail}
                </div>
              ) : null}
            </div>
            <div style={{
              background: 'var(--lift-surface-2)',
              border: '1px solid var(--lift-line-soft)',
              borderRadius: 8,
              padding: '5px 9px',
              font: '500 11px/1 var(--lift-mono)',
              color: 'var(--lift-text-muted)',
              flexShrink: 0,
            }}>
              ~{prescription.durationMin}m
            </div>
          </div>
        ) : (
          <div style={{ font: '400 13px/1.4 var(--lift-sans)', color: 'var(--lift-text-muted)' }}>
            No fixed session today — I'll help you pick the best thing to do next.
          </div>
        )}
      </div>

      {/* ── CTA (outside card, full-width) ──
          When the session is already logged this is a STATUS, not an action —
          render an inert element (no button affordance, no click) so it reads
          as confirmation rather than something still to tap. */}
      {isCompleted ? (
        <div
          role="status"
          style={{
            width: '100%',
            height: 54,
            background: 'var(--lift-surface-2)',
            border: '1px solid var(--lift-border)',
            borderRadius: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <span style={{
            font: '600 15px/1 var(--lift-sans)',
            color: 'var(--lift-text-muted)',
            letterSpacing: '.01em',
          }}>
            {action.label}
          </span>
        </div>
      ) : (
        <button
          type="button"
          className="lift-today-start-btn"
          onClick={onAction}
          style={{
            width: '100%',
            height: 54,
            background: 'var(--lift-accent)',
            border: 'none',
            borderRadius: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          <span style={{
            font: '600 15px/1 var(--lift-sans)',
            color: 'var(--lift-accent-ink, #fff)',
            letterSpacing: '.01em',
          }}>
            {action.label}
          </span>
        </button>
      )}

    </div>
  );
}
