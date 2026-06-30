// CoachMoment — centers the life coach in the daily check-in.
//
// Appears after mood is logged. Shows:
//   - A line of adaptive guidance in the chosen persona's voice, with the
//     quiet lotus presence beside it
//   - EXACTLY ONE next action, chosen by selectCoachAction (pure):
//       · with a focus  → today's small path step (mark done here; a gentle
//         lotus blooms when it's marked done)
//       · without focus → one gentle action (just note it / talk it through)
//         that persists free text via addJournalEntry, plus a quiet invite to
//         set a focus — never a broken card, never two competing next steps
//
// composeGuidance is safe with no intents; the step card is only built for the
// 'one-small-step' action, so todaysStep is never called without an intentId.

import { useState } from 'react';
import type { ChiwitState } from '../../lib/store';
import { todayLocal, addJournalEntry } from '../../lib/store';
import {
  composeGuidance,
  intentsOf,
  ensureDailySteps,
  todaysStep,
  resolveStep,
  guideById,
  personaById,
  selectCoachAction,
} from '../../lib/coach';
import { LotusMark } from '../LotusMark.tsx';

interface CoachMomentProps {
  state: ChiwitState;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  today?: string;
  /** Called to navigate to the Focus tab */
  onGoPath?: () => void;
}

export function CoachMoment({ state, setState, today = todayLocal(), onGoPath }: CoachMomentProps) {
  const mood = state.days[today]?.mood;

  // Inline free-text note for the no-focus action — persists via addJournalEntry.
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noted, setNoted] = useState(false);

  // Only show after mood is logged
  if (!mood) return null;

  const guidance = composeGuidance(state, today);
  const persona = personaById(state.coachPersona ?? 'gentle');
  const action = selectCoachAction(state, today);

  // ── Path step (only for the one-small-step action) ─────────────────────────
  const stateWithSteps = action.kind === 'one-small-step' ? ensureDailySteps(state, today) : state;
  const intentId = action.intentId;
  const step = intentId ? todaysStep(stateWithSteps, intentId, today) : undefined;
  const intent = intentId ? intentsOf(stateWithSteps).find((i) => i.id === intentId) : undefined;
  const guide = intent ? guideById(intent.guide) : undefined;

  function handleMarkStep(status: 'done' | 'skipped') {
    if (!intentId) return;
    setState((prev) => {
      const withSteps = ensureDailySteps(prev, today);
      const s = todaysStep(withSteps, intentId, today);
      return s ? resolveStep(withSteps, s.id, status) : withSteps;
    });
  }

  function saveNote() {
    const text = noteText.trim();
    if (!text) { setNoteOpen(false); return; }
    setState((prev) => addJournalEntry(prev, today, text));
    setNoteText('');
    setNoteOpen(false);
    setNoted(true);
  }

  const isTalk = action.kind === 'talk-it-through';
  const actionLabel = isTalk ? 'talk it through' : 'just note it';
  const notePlaceholder = isTalk ? "what's sitting with you?" : 'anything you want to note';

  return (
    <div className="chiwit-coach-moment">
      {/* Guidance line — lotus is the quiet coach presence */}
      <div className="chiwit-coach-moment__header">
        <LotusMark size={22} className="chiwit-coach-moment__lotus" />
        <p className="chiwit-coach-moment__guidance" data-persona={persona.id}>
          {guidance}
        </p>
      </div>

      {/* One next action */}
      {action.kind === 'one-small-step' && step ? (
        <div
          className={`chiwit-coach-moment__step ${step.status === 'done' ? 'is-done' : step.status === 'skipped' ? 'is-skipped' : ''}`}
          style={{ '--guide-accent': guide?.accentVar } as React.CSSProperties}
        >
          <span className="chiwit-coach-moment__step-guide">{guide?.name}</span>
          <p className="chiwit-coach-moment__step-text">{step.text}</p>
          <div className="chiwit-coach-moment__step-actions">
            <button
              type="button"
              className={`chiwit-coach-moment__step-btn chiwit-coach-moment__step-btn--done ${step.status === 'done' ? 'is-active' : ''}`}
              onClick={() => handleMarkStep('done')}
              aria-pressed={step.status === 'done'}
            >
              {step.status === 'done' ? 'done ✓' : 'mark done'}
            </button>
            {step.status !== 'done' && (
              <button
                type="button"
                className="chiwit-coach-moment__step-btn chiwit-coach-moment__step-btn--skip"
                onClick={() => handleMarkStep('skipped')}
                aria-pressed={step.status === 'skipped'}
              >
                not today
              </button>
            )}
          </div>
          {/* Gentle bloom when the step is done */}
          {step.status === 'done' && (
            <div className="chiwit-coach-moment__bloom" aria-hidden="true">
              <LotusMark bloom size={30} />
            </div>
          )}
        </div>
      ) : action.kind !== 'one-small-step' ? (
        /* No focus — one gentle, persisting action + a quiet invite */
        <div className="chiwit-coach-moment__offer">
          {noted ? (
            <p className="chiwit-coach-moment__noted">noted. it's kept on this phone.</p>
          ) : noteOpen ? (
            <div className="chiwit-coach-moment__note">
              <textarea
                className="chiwit-coach-moment__note-input"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={notePlaceholder}
                rows={3}
                aria-label={actionLabel}
                autoFocus
              />
              <div className="chiwit-coach-moment__note-actions">
                <button
                  type="button"
                  className="chiwit-coach-moment__step-btn chiwit-coach-moment__step-btn--done"
                  onClick={saveNote}
                  disabled={!noteText.trim()}
                >
                  keep it
                </button>
                <button
                  type="button"
                  className="chiwit-coach-moment__step-btn chiwit-coach-moment__step-btn--skip"
                  onClick={() => { setNoteText(''); setNoteOpen(false); }}
                >
                  not now
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="chiwit-coach-moment__action"
              onClick={() => setNoteOpen(true)}
            >
              {actionLabel}
            </button>
          )}

          {action.inviteFocus && !noteOpen && (
            <p className="chiwit-coach-moment__no-path">
              {onGoPath ? (
                <>
                  or set a focus on{' '}
                  <button
                    type="button"
                    className="chiwit-coach-moment__path-link"
                    onClick={onGoPath}
                  >
                    Focus
                  </button>{' '}
                  when you're ready.
                </>
              ) : (
                "or set a focus when you're ready."
              )}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
