/**
 * Adaptation — "COACH · THIS MORNING" card (dc screen 06, exact match).
 *
 * Receives an AdaptationResult, before/after labels, and two callbacks:
 *   onKeepOriginal — discard the adapted plan, stay on original
 *   onAccept       — persist the adapted plan
 *
 * Rendered as a full-page overlay (not a modal). No scrolling needed on mobile.
 */

import type { AdaptationResult } from '../engine/types.ts';

interface AdaptationProps {
  result: AdaptationResult;
  onKeepOriginal: () => void;
  onAccept: () => void;
}

/**
 * Format a fractional load delta as "+18%" / "−5%" etc.
 * Returns null when the value is null or the action is 'none'.
 */
function fmtLoadPct(val: number | null | undefined): string | null {
  if (val == null) return null;
  const pct = Math.round(Math.abs(val) * 100);
  return `${val >= 0 ? '+' : '−'}${pct}%`;
}

export function AdaptationCard({ result, onKeepOriginal, onAccept }: AdaptationProps) {
  const { headline, reason, before, now: nowLabel, why } = result;

  const loadStr = fmtLoadPct(why?.sevenDayLoadPct);
  const readinessVal = why?.readiness != null ? Math.round(why.readiness) : null;
  const deloadNote = why?.deloadNote;

  const hasBeforeAfter = before != null && nowLabel != null;

  return (
    <div className="lift-adaptation">
      {/* Eyebrow */}
      <p className="lift-adaptation__eyebrow">COACH · THIS MORNING</p>

      {/* Headline */}
      <h1 className="lift-adaptation__headline">
        {headline ?? result.reason}
      </h1>

      {/* Reasoning paragraph */}
      <div className="lift-adaptation__reason-card">
        <p className="lift-adaptation__reason">{reason}</p>
      </div>

      {/* Before → Now row */}
      {hasBeforeAfter && (
        <div className="lift-adaptation__change-card">
          <p className="lift-adaptation__session-label">
            {result.weekIndex != null ? `WEEK ${result.weekIndex + 1} SESSION` : "SESSION"}
          </p>
          <div className="lift-adaptation__before-after">
            <div className="lift-adaptation__before-col">
              <span className="lift-adaptation__before-label">BEFORE</span>
              <span className="lift-adaptation__before-value">{before}</span>
            </div>
            <span className="lift-adaptation__arrow">→</span>
            <div className="lift-adaptation__now-col">
              <span className="lift-adaptation__now-label">NOW</span>
              <span className="lift-adaptation__now-value">{nowLabel}</span>
            </div>
          </div>
        </div>
      )}

      {/* WHY stat row */}
      {(loadStr || readinessVal != null || deloadNote) && (
        <div className="lift-adaptation__why-card">
          <p className="lift-adaptation__why-eyebrow">WHY</p>
          <div className="lift-adaptation__stats">
            {loadStr && (
              <div className="lift-adaptation__stat">
                <span className="lift-adaptation__stat-value lift-adaptation__stat-value--load">
                  {loadStr}
                </span>
                <span className="lift-adaptation__stat-label">7-day load</span>
              </div>
            )}
            {readinessVal != null && (
              <div className="lift-adaptation__stat">
                <span className="lift-adaptation__stat-value">
                  {readinessVal}
                </span>
                <span className="lift-adaptation__stat-label">readiness</span>
              </div>
            )}
            {deloadNote && (
              <div className="lift-adaptation__stat">
                <span className="lift-adaptation__stat-value lift-adaptation__stat-value--neutral">
                  wk&nbsp;4
                </span>
                <span className="lift-adaptation__stat-label">deload stays</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="lift-adaptation__actions">
        <button
          type="button"
          className="lift-adaptation__btn-secondary"
          onClick={onKeepOriginal}
        >
          Keep my original
        </button>
        <button
          type="button"
          className="lift-adaptation__btn-primary"
          onClick={onAccept}
        >
          Sounds right
        </button>
      </div>

      {/* Privacy footer */}
      <p className="lift-adaptation__footer">
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
          style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 6 }}
        >
          <rect x="2" y="6" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.2" fill="none"/>
          <path d="M4.5 6V4.5a2.5 2.5 0 0 1 5 0V6" stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round"/>
        </svg>
        Computed on your device — never uploaded.
      </p>
    </div>
  );
}
