/**
 * Launch — value-first first-run screen.
 *
 * Replaces the old "What are we building toward?" 6-step intake as the very
 * first thing a new user sees. Priority order:
 *   1. PRIMARY   "Start a quick lift"        → straight into the set logger.
 *   2. SECONDARY "Build a plan"              → the full coach onboarding.
 *   3. TERTIARY  "Log something from memory" → pick any sport and record it.
 *
 * Setup is skippable and reversible: nothing here asks the six questions, and
 * every deeper screen stays reachable. Paints only the app's own `.lift-onboard__*`
 * classes + `--lift-*` tokens, so iron/chalk/clay/signal all render correctly.
 */
import { useState } from 'react';

interface LaunchPageProps {
  /** Start logging immediately on a default movement (no questions). */
  onStartQuickLift: () => void | Promise<void>;
  /** Open the full multi-step coach onboarding. */
  onBuildPlan: () => void;
  /** Onboard with defaults, then open the sport chooser to record an activity. */
  onLogFromMemory: () => void | Promise<void>;
}

export function LaunchPage({ onStartQuickLift, onBuildPlan, onLogFromMemory }: LaunchPageProps): React.ReactElement {
  const [busy, setBusy] = useState(false);

  async function run(action: () => void | Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lift-onboard">
      <div className="lift-onboard__header">
        <p className="lift-onboard__wordmark">Lift</p>
      </div>

      <div className="lift-onboard__body">
        <p className="lift-onboard__eyebrow">Welcome</p>
        <h1 className="lift-onboard__h1">Let's get you lifting.</h1>
        <p className="lift-onboard__sub">
          Log your first set now — no setup needed. You can build a full plan whenever you're ready.
        </p>

        {/* PRIMARY — straight into logging */}
        <button
          type="button"
          className="lift-onboard__cta"
          onClick={() => void run(onStartQuickLift)}
          disabled={busy}
        >
          {busy ? 'Starting…' : 'Start a quick lift'}
        </button>
        <p className="lift-onboard__footnote">Pick up the bar and log a set in seconds.</p>

        {/* SECONDARY — the full coach onboarding */}
        <button
          type="button"
          className="lift-onboard__plan-card"
          onClick={onBuildPlan}
          disabled={busy}
        >
          <span className="lift-onboard__plan-head">
            <span className="lift-onboard__plan-title">Build a plan</span>
            <span className="lift-onboard__plan-arrow" aria-hidden="true">→</span>
          </span>
          <span className="lift-onboard__plan-sub">
            Answer a few questions and the coach shapes a tailored block for you.
          </span>
        </button>

        {/* TERTIARY — record any activity */}
        <button
          type="button"
          className="lift-onboard__skip"
          onClick={() => void run(onLogFromMemory)}
          disabled={busy}
        >
          Log something from memory
        </button>
      </div>
    </div>
  );
}
