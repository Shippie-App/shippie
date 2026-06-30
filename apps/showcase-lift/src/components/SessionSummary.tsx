/**
 * Session-complete keepsake modal (N1).
 * Quiet ceremony — no confetti, no macho copy.
 * navigator.share({ text }) guarded; clipboard fallback.
 */
import { useEffect, useRef, useState } from 'react';
import type { SessionSummary } from '../lib/session-summary.ts';
import { buildShareText } from '../lib/session-summary.ts';
import { useEscapeKey } from '../lib/use-escape-key.ts';

interface Props {
  summary: SessionSummary;
  onDone: () => void;
  onViewHistory: () => void;
}

export function SessionSummaryModal({ summary, onDone, onViewHistory }: Props) {
  const [copied, setCopied] = useState(false);
  const doneRef = useRef<HTMLButtonElement>(null);

  // Focus the Done button on mount
  useEffect(() => {
    doneRef.current?.focus();
  }, []);

  // Escape closes
  useEscapeKey(onDone);

  async function handleShare() {
    const text = buildShareText(summary);
    const title = summary.headline;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text });
        return;
      } catch {
        // User cancelled or share failed — fall through to clipboard
      }
    }
    // Clipboard fallback
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard also blocked — silent fail
    }
  }

  return (
    <div
      className="lift-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Session complete"
      onClick={onDone}
    >
      <div className="lift-sheet lift-session-summary" onClick={(e) => e.stopPropagation()}>
        <header className="lift-session-summary__head">
          <p className="lift-session-summary__headline">{summary.headline}</p>
        </header>

        <div className="lift-session-summary__stats">
          <div className="lift-session-summary__stat">
            <span className="lift-session-summary__stat-val">
              {summary.totalTonnage.toLocaleString()}
            </span>
            <span className="lift-session-summary__stat-unit">{summary.unit} moved</span>
          </div>
          <div className="lift-session-summary__stat">
            <span className="lift-session-summary__stat-val">{summary.setCount}</span>
            <span className="lift-session-summary__stat-unit">
              {summary.setCount === 1 ? 'set' : 'sets'}
            </span>
          </div>
          <div className="lift-session-summary__stat">
            <span className="lift-session-summary__stat-val">{summary.durationMinutes}</span>
            <span className="lift-session-summary__stat-unit">min</span>
          </div>
          <div className="lift-session-summary__stat">
            <span className="lift-session-summary__stat-val">{summary.exerciseCount}</span>
            <span className="lift-session-summary__stat-unit">
              {summary.exerciseCount === 1 ? 'exercise' : 'exercises'}
            </span>
          </div>
        </div>

        {summary.prs.length > 0 ? (
          <ul className="lift-session-summary__prs">
            {summary.prs.map((pr, i) => (
              <li key={i} className="lift-session-summary__pr">
                PR — {pr.exerciseName}: {pr.weight} {pr.unit} × {pr.reps}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="lift-session-summary__actions">
          <button
            type="button"
            className="lift-primary-btn"
            onClick={handleShare}
          >
            {copied ? 'Copied' : 'Share'}
          </button>
          <button
            type="button"
            className="lift-secondary-btn"
            onClick={onViewHistory}
          >
            View history
          </button>
          <button
            ref={doneRef}
            type="button"
            className="lift-text-btn"
            onClick={onDone}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
