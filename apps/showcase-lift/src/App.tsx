import { useState } from 'react';
import { LiftStateProvider, useLift } from './state/lift-state.tsx';
import type { CardioSessionResult } from './state/lift-state.tsx';
import { TodayPage } from './pages/Today.tsx';
import { SessionLiftPage } from './pages/SessionLift.tsx';
import { SessionRunPage } from './pages/SessionRun.tsx';
import { SessionSwimPage } from './pages/SessionSwim.tsx';
import { SessionCardioPage } from './pages/SessionCardio.tsx';
import { SportChooserPage } from './pages/SportChooser.tsx';
import { SessionComplete } from './pages/SessionComplete.tsx';
import { AdaptationCard } from './pages/Adaptation.tsx';
import { TrainPage } from './pages/Train.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { PrintView } from './pages/PrintView.tsx';
import { TemplateEditor } from './pages/TemplateEditor.tsx';
import { BottomNav } from './components/BottomNav.tsx';
import type { Modality } from './engine/types.ts';
import type { SessionSummary } from './lib/session-summary.ts';
import { OnboardingPage } from './pages/Onboarding.tsx';
import { LaunchPage } from './pages/Launch.tsx';
import { DEFAULT_QUICK_PROFILE } from './lib/quick-start.ts';
import { YouPage } from './pages/You.tsx';

export function App() {
  return (
    <LiftStateProvider>
      <Shell />
    </LiftStateProvider>
  );
}

// ─── Complete result union (held during the session-complete screen) ──────────

type CompleteResult =
  | { kind: 'lift'; summary: SessionSummary; lastExerciseName?: string }
  | { kind: 'cardio'; result: CardioSessionResult };

function Shell() {
  const lift = useLift();

  // sport-chooser visible flag (shown as a full-screen overlay, not a modal)
  const [showSportChooser, setShowSportChooser] = useState(false);
  // First-run mode: value-first launch screen vs. the full coach onboarding.
  const [firstRunMode, setFirstRunMode] = useState<'launch' | 'build-plan'>('launch');
  // cardio modality that was started (drives which logger to show)
  const [activeCardioModality, setActiveCardioModality] = useState<Modality | null>(null);
  // pending session-complete result
  const [completeResult, setCompleteResult] = useState<CompleteResult | null>(null);

  if (!lift.ready) {
    return (
      <div className="lift-app lift-app--loading">
        <p className="lift-loading">Lift</p>
        <p className="lift-loading-sub">Loading your workouts…</p>
      </div>
    );
  }

  // First-run gate — show when not onboarded (first run OR after "Rebuild my plan").
  // Value-first: lead with logging, keep the full coach onboarding behind "Build a plan".
  if (!lift.onboarded) {
    return (
      <div className="lift-app">
        <main className="lift-main lift-main--onboarding">
          {firstRunMode === 'build-plan' ? (
            <OnboardingPage
              onDone={() => lift.setMainTab('today')}
              onBack={() => setFirstRunMode('launch')}
            />
          ) : (
            <LaunchPage
              onStartQuickLift={() => lift.startQuickLift()}
              onBuildPlan={() => setFirstRunMode('build-plan')}
              onLogFromMemory={async () => {
                // Bring the chooser up first so it shows the instant the gate flips.
                setShowSportChooser(true);
                await lift.completeOnboarding(DEFAULT_QUICK_PROFILE);
                lift.setMainTab('today');
              }}
            />
          )}
        </main>
      </div>
    );
  }

  // When SessionComplete is showing, it renders over everything
  if (completeResult) {
    return (
      <div className="lift-app">
        {/* Dimmed base — show today so there's something behind the sheet */}
        <main className="lift-main" aria-hidden="true">
          <TodayPage />
        </main>
        <SessionComplete
          mode={
            completeResult.kind === 'lift'
              ? { kind: 'lift', summary: completeResult.summary }
              : { kind: 'cardio', result: completeResult.result }
          }
          lastExerciseName={completeResult.kind === 'lift' ? completeResult.lastExerciseName : undefined}
          onDone={() => {
            setCompleteResult(null);
            setActiveCardioModality(null);
            // Force-recompute the batch so Progress + Today reflect the
            // just-completed session immediately (no wait until next calendar day).
            void lift.recomputeBatch();
            lift.setMainTab('today');
          }}
          onViewHistory={() => {
            setCompleteResult(null);
            setActiveCardioModality(null);
            lift.setMainTab('you');
          }}
        />
      </div>
    );
  }

  // Derive which "today" screen to show
  const modality = lift.activeSessionModality;
  const isLift = lift.isLiftSessionActive;
  const isCardio = lift.isCardioSessionActive;
  const cardioMod = activeCardioModality ?? (isCardio ? modality : null);

  const showLiftSession  = isLift  && lift.mainTab === 'today' && !lift.sessionMinimized;
  const showCardioLogger = isCardio && lift.mainTab === 'today' && cardioMod !== null;

  const hasOverlay = lift.overlay !== null;

  // Sport-chooser takes over as a full-screen page (Today tab)
  if (showSportChooser && lift.mainTab === 'today') {
    return (
      <div className="lift-app">
        <main className="lift-main">
          <SportChooserPage
            onBack={() => setShowSportChooser(false)}
            onStarted={(m) => {
              setActiveCardioModality(m === 'lift' ? null : m);
              setShowSportChooser(false);
            }}
          />
        </main>
        {/* No bottom nav during chooser */}
      </div>
    );
  }

  function handleCardioFinished(result: CardioSessionResult) {
    setCompleteResult({ kind: 'cardio', result });
  }

  return (
    <div className="lift-app">
      <main className="lift-main" aria-hidden={hasOverlay || undefined}>

        {/* ── Today tab content ── */}
        {lift.mainTab === 'today' && showLiftSession ? (
          <SessionLiftPage
            onBack={() => lift.setSessionMinimized(true)}
            onComplete={(summary, lastExerciseName) =>
              setCompleteResult({ kind: 'lift', summary, lastExerciseName })
            }
          />
        ) : lift.mainTab === 'today' && showCardioLogger && cardioMod ? (
          /* Cardio logger — pick correct screen by modality */
          cardioMod === 'run' ? (
            <SessionRunPage
              onBack={() => { setActiveCardioModality(null); }}
              onFinished={handleCardioFinished}
            />
          ) : cardioMod === 'swim' ? (
            <SessionSwimPage
              onBack={() => { setActiveCardioModality(null); }}
              onFinished={handleCardioFinished}
            />
          ) : (
            <SessionCardioPage
              modality={cardioMod}
              onBack={() => { setActiveCardioModality(null); }}
              onFinished={handleCardioFinished}
            />
          )
        ) : lift.mainTab === 'today' ? (
          <TodayPage onOpenSportChooser={() => setShowSportChooser(true)} />
        ) : null}

        {lift.mainTab === 'train' ? <TrainPage /> : null}
        {lift.mainTab === 'you'   ? <YouPage />   : null}

      </main>

      {hasOverlay ? (
        <div className="lift-overlay-layer">
          {lift.overlay?.kind === 'settings'      ? <SettingsPage /> : null}
          {lift.overlay?.kind === 'print'         ? <PrintView />    : null}
          {lift.overlay?.kind === 'template-edit' ? (
            <TemplateEditor
              forkOf={lift.overlay.forkOf}
              onClose={lift.closeOverlay}
            />
          ) : null}
          {lift.overlay?.kind === 'adaptation' ? (
            <AdaptationCard
              result={lift.overlay.result}
              onKeepOriginal={() => {
                lift.revertAdaptation();
                lift.closeOverlay();
              }}
              onAccept={() => {
                void lift.acceptAdaptation();
                lift.closeOverlay();
              }}
            />
          ) : null}
        </div>
      ) : showLiftSession || showCardioLogger ? (
        /* No bottom nav during active session loggers.
           Adaptation is now shown inline in Today's CoachHero — no separate overlay needed. */
        null
      ) : (
        <BottomNav
          active={lift.mainTab}
          onChange={lift.setMainTab}
          onSettings={() => lift.openOverlay({ kind: 'settings' })}
          hasOpenWorkout={Boolean(lift.openWorkout)}
        />
      )}
    </div>
  );
}

// YouPage is now imported from ./pages/You.tsx above.
// The old YouPage function (wrapping SettingsPage) has been replaced by the new You screen.
