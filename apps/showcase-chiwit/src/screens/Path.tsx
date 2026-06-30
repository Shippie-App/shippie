import { useEffect, useState } from 'react';
import type { ChiwitState } from '../lib/store';
import { todayLocal } from '../lib/store';
import type { GuideId, CoachPersona } from '../lib/coach';
import {
  GUIDES,
  guideById,
  PERSONAS,
  personaById,
  setCoachPersona,
  intentsOf,
  hasPath,
  addIntent,
  removeIntent,
  ensureDailySteps,
  todaysStep,
  resolveStep,
  rerollStep,
  intentProgress,
  pathSummary,
  composeGuidance,
  dailyGuidance,
} from '../lib/coach';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';

interface PathProps {
  state: ChiwitState;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  shippie?: Pick<ShippieIframeSdk, 'ai'>;
  onCheckIn: () => void;
}

function greeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'morning.';
  if (h >= 12 && h < 17) return 'afternoon.';
  if (h >= 17 && h < 22) return 'evening.';
  return 'late.';
}

// Inline "declare a growth area" picker — pick a guide, choose or write an
// aspiration. Used both for first-run onboarding and "add another area".
function GrowPicker({
  onCommit,
  onCancel,
  initialGuide,
}: {
  onCommit: (guide: GuideId, aspiration: string) => void;
  onCancel?: () => void;
  initialGuide?: GuideId;
}) {
  const [guide, setGuide] = useState<GuideId | null>(initialGuide ?? null);
  const [aspiration, setAspiration] = useState('');

  return (
    <div className="chiwit-grow">
      <p className="chiwit-grow__prompt">where do you want to grow?</p>
      <div className="chiwit-grow__guides">
        {GUIDES.map((g) => (
          <button
            key={g.id}
            type="button"
            className={`chiwit-grow__guide ${guide === g.id ? 'is-chosen' : ''}`}
            style={{ '--guide-accent': g.accentVar } as React.CSSProperties}
            onClick={() => { setGuide(g.id); setAspiration(''); }}
            aria-pressed={guide === g.id}
          >
            <span className="chiwit-grow__guide-name">{g.name}</span>
            <span className="chiwit-grow__guide-tagline">{g.tagline}</span>
          </button>
        ))}
      </div>

      {guide && (
        <div
          className="chiwit-grow__aspiration"
          style={{ '--guide-accent': guideById(guide).accentVar } as React.CSSProperties}
        >
          <p className="chiwit-grow__sub">what would growing here look like?</p>
          <div className="chiwit-grow__chips">
            {guideById(guide).aspirations.map((a) => (
              <button
                key={a}
                type="button"
                className={`chiwit-grow__chip ${aspiration === a ? 'is-active' : ''}`}
                onClick={() => setAspiration(a)}
              >
                {a}
              </button>
            ))}
          </div>
          <form
            className="chiwit-grow__form"
            onSubmit={(e) => {
              e.preventDefault();
              if (aspiration.trim()) onCommit(guide, aspiration);
            }}
          >
            <input
              className="chiwit-grow__input"
              value={aspiration}
              onChange={(e) => setAspiration(e.target.value)}
              placeholder="or say it in your own words"
              aria-label="your aspiration"
            />
            <button
              type="submit"
              className="chiwit-grow__begin"
              disabled={!aspiration.trim()}
            >
              begin
            </button>
          </form>
        </div>
      )}

      {onCancel && (
        <button type="button" className="chiwit-grow__cancel" onClick={onCancel}>
          not now
        </button>
      )}
    </div>
  );
}

// Choose the coach's voice up front. Pure presentational; the chosen persona
// shapes every guidance line.
function PersonaPicker({
  selected,
  onSelect,
}: {
  selected: CoachPersona;
  onSelect: (persona: CoachPersona) => void;
}) {
  return (
    <div className="chiwit-persona">
      <p className="chiwit-persona__prompt">who should walk with you?</p>
      <div className="chiwit-persona__list">
        {PERSONAS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`chiwit-persona__card ${selected === p.id ? 'is-chosen' : ''}`}
            onClick={() => onSelect(p.id)}
            aria-pressed={selected === p.id}
          >
            <span className="chiwit-persona__name">{p.name}</span>
            <span className="chiwit-persona__blurb">{p.blurb}</span>
            <span className="chiwit-persona__sample">“{p.sample}”</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// Compact daily mood — the simplest, most useful capture, right on the coach
// home. Tapping a word writes today's mood, which the coach immediately reads
// (see composeGuidance) so the guidance reacts to how you actually feel.
function MoodMirror({
  mood,
  onCheckIn,
}: {
  mood: string | undefined;
  onCheckIn: () => void;
}) {
  return (
    <div className="chiwit-path__mood">
      <span className="chiwit-path__mood-label">today's check-in</span>
      <button type="button" className="chiwit-path__mood-mirror" onClick={onCheckIn}>
        <strong>{mood ? mood : 'not checked in yet'}</strong>
        <span>{mood ? 'change on Today' : 'check in on Today'}</span>
      </button>
    </div>
  );
}

export function Path({ state, setState, shippie, onCheckIn }: PathProps) {
  const today = todayLocal();
  const intents = intentsOf(state);
  const summary = pathSummary(state, today);
  const persona = state.coachPersona ?? 'gentle';
  const todayMood = state.days[today]?.mood;

  const [adding, setAdding] = useState(false);
  const [onboardStep, setOnboardStep] = useState<'persona' | 'grow'>('persona');
  const [guidance, setGuidance] = useState<{ text: string; source: 'ai' | 'local' }>(() => ({
    text: composeGuidance(state, today),
    source: 'local',
  }));

  // Make sure today has a step for every intention (idempotent).
  useEffect(() => {
    setState((prev) => ensureDailySteps(prev, today));
  }, [today, intents.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Coaching line — deterministic by default, AI when opted in. Mirrors the
  // Letter screen's reflection gating exactly.
  useEffect(() => {
    let alive = true;
    setGuidance({ text: composeGuidance(state, today), source: 'local' });
    if (!state.aiConsent || !shippie || !hasPath(state)) return;
    dailyGuidance(shippie, state, today)
      .then((g) => { if (alive) setGuidance(g); })
      .catch(() => {});
    return () => { alive = false; };
    // re-run when the path or today's progress meaningfully changes
  }, [today, state.aiConsent, shippie, summary.stepsDoneToday, summary.openToday, intents.length, todayMood, persona]); // eslint-disable-line react-hooks/exhaustive-deps

  function commitIntent(guide: GuideId, aspiration: string) {
    setState((prev) => ensureDailySteps(addIntent(prev, guide, aspiration), today));
    setAdding(false);
  }

  if (!hasPath(state)) {
    return (
      <div className="chiwit-screen chiwit-path chiwit-path--onboard">
        <p className="chiwit-path__greeting">{greeting()}</p>
        <h2 className="chiwit-path__title">your focus</h2>
        <p className="chiwit-path__intro">
          chiwit can walk with you as a quiet growth coach. it all stays on this
          phone.
        </p>
        {onboardStep === 'persona' ? (
          <>
            <PersonaPicker
              selected={persona}
              onSelect={(p) => setState((prev) => setCoachPersona(prev, p))}
            />
            <button
              type="button"
              className="chiwit-path__checkin"
              onClick={() => setOnboardStep('grow')}
            >
              next →
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="chiwit-grow__cancel"
              onClick={() => setOnboardStep('persona')}
            >
              ← change coach
            </button>
            <GrowPicker onCommit={commitIntent} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="chiwit-screen chiwit-path">
      <div className="chiwit-path__main">
        <p className="chiwit-path__greeting">{greeting()}</p>
        <h2 className="chiwit-path__title">your focus</h2>

        <p className={`chiwit-path__guidance ${guidance.source === 'ai' ? 'is-ai' : ''}`}>
          {guidance.text}
        </p>

        <MoodMirror mood={todayMood} onCheckIn={onCheckIn} />

        <div className="chiwit-path__cards">
          {intents.map((intent) => {
            const guide = guideById(intent.guide);
            const step = todaysStep(state, intent.id, today);
            const progress = intentProgress(state, intent.id, today);
            const done = step?.status === 'done';
            const skipped = step?.status === 'skipped';
            return (
              <section
                key={intent.id}
                className="chiwit-path__card"
                style={{ '--guide-accent': guide.accentVar } as React.CSSProperties}
              >
                <header className="chiwit-path__card-head">
                  <span className="chiwit-path__guide-name">{guide.name}</span>
                  <span className="chiwit-path__aspiration">{intent.aspiration}</span>
                </header>

                {step && (
                  <div className={`chiwit-path__step ${done ? 'is-done' : ''} ${skipped ? 'is-skipped' : ''}`}>
                    <button
                      type="button"
                      className="chiwit-path__check"
                      onClick={() => setState((prev) => resolveStep(prev, step.id, 'done'))}
                      aria-pressed={done}
                      aria-label={done ? 'mark step not done' : 'mark step done'}
                    >
                      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                        <circle cx="11" cy="11" r="10" fill="none" stroke="currentColor" strokeWidth="1.5" />
                        {done && (
                          <path d="M6 11.5l3.2 3.2L16 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        )}
                      </svg>
                    </button>
                    <p className="chiwit-path__step-text">
                      {skipped ? 'set aside for today.' : step.text}
                    </p>
                  </div>
                )}

                <div className="chiwit-path__card-foot">
                  <span className="chiwit-path__streak">
                    {progress.streak >= 2
                      ? `${progress.streak} days walking`
                      : progress.daysWalked > 0
                      ? `${progress.daysWalked} ${progress.daysWalked === 1 ? 'day' : 'days'} so far`
                      : 'a fresh start'}
                  </span>
                  <span className="chiwit-path__card-actions">
                    {!done && step && !skipped && (
                      <button
                        type="button"
                        className="chiwit-path__quiet"
                        onClick={() => setState((prev) => rerollStep(prev, step.id, today))}
                      >
                        another
                      </button>
                    )}
                    {step && !done && (
                      <button
                        type="button"
                        className="chiwit-path__quiet"
                        onClick={() => setState((prev) => resolveStep(prev, step.id, skipped ? 'done' : 'skipped'))}
                      >
                        {skipped ? 'undo' : 'not today'}
                      </button>
                    )}
                    {intents.length > 0 && (
                      <button
                        type="button"
                        className="chiwit-path__quiet chiwit-path__quiet--remove"
                        onClick={() => setState((prev) => removeIntent(prev, intent.id))}
                        aria-label={`stop walking the ${guide.name} path`}
                      >
                        release
                      </button>
                    )}
                  </span>
                </div>
              </section>
            );
          })}
        </div>

        {adding ? (
          <div className="chiwit-path__add-panel">
            <GrowPicker onCommit={commitIntent} onCancel={() => setAdding(false)} />
          </div>
        ) : (
          <button type="button" className="chiwit-path__add" onClick={() => setAdding(true)}>
            + grow somewhere new
          </button>
        )}

        <button type="button" className="chiwit-path__checkin" onClick={onCheckIn}>
          check in on today →
        </button>
      </div>

      <aside className="chiwit-path__context" aria-label="Path context">
        <div>
          <span className="chiwit-path__context-kicker">today</span>
          <strong>
            {summary.openToday === 0
              ? 'all steps done'
              : `${summary.stepsDoneToday}/${summary.stepsDoneToday + summary.openToday} steps`}
          </strong>
          <span>one small step is enough.</span>
        </div>
        <div>
          <span className="chiwit-path__context-kicker">path</span>
          <strong>{summary.guides === 1 ? '1 guide' : `${summary.guides} guides`}</strong>
          <span>{summary.stepsDone} {summary.stepsDone === 1 ? 'step' : 'steps'} walked in all</span>
        </div>
        <div>
          <span className="chiwit-path__context-kicker">private</span>
          <strong>stays on this phone</strong>
          <span>{state.aiConsent ? 'guide voice uses on-device ai' : 'turn on the ai voice in export'}</span>
        </div>
      </aside>
    </div>
  );
}
