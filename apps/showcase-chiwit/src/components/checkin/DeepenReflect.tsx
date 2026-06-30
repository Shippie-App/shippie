// DeepenReflect — "reflect on it"
//
// Collapsed by default. Contains spirit practices (tappable), a gratitude
// one-liner, and the journal. Also carries the voice/tomorrow/yourwords links.
// All writes go through canonical store/practices actions.

import { useState, useId } from 'react';
import type { ChiwitState } from '../../lib/store';
import { addJournalEntry, deleteJournalEntry, markHintSeen } from '../../lib/store';
import { allPractices, logPractice, momentToPractice, practiceById, setGratitude } from '../../lib/practices';
import { pickKindQuestion } from '../../lib/reflection';
import type { MomentMode } from '../../sheets/Moment';

interface DeepenReflectProps {
  state: ChiwitState;
  today: string;
  mood?: string;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  onBroadcastMindful: (kind: string) => void;
  onOpenVoice: () => void;
  onOpenTomorrow: () => void;
  onOpenYourWords: () => void;
  onOpenMoment: (mode: MomentMode) => void;
  showEveningPrompt: boolean;
  /** Controlled accordion: open state + toggle, lifted to Today. */
  open: boolean;
  onToggle: () => void;
}

export function DeepenReflect({
  state,
  today,
  mood,
  setState,
  onBroadcastMindful,
  onOpenVoice,
  onOpenTomorrow,
  onOpenYourWords,
  onOpenMoment,
  showEveningPrompt,
  open,
  onToggle,
}: DeepenReflectProps) {
  const [gratitudeText, setGratitudeText] = useState(state.days[today]?.gratitude ?? '');
  const [journalText, setJournalText] = useState('');
  const journalId = useId();

  const day = state.days[today];
  const practices = allPractices(state);
  const todayPractices = day?.practices ?? {};
  const todayMoments = (state.moments ?? []).filter((m) => {
    const d = new Date(m.at);
    const y = d.getFullYear(), mo = d.getMonth(), dd = d.getDate();
    const [ty, tm, tdStr] = today.split('-').map(Number);
    return y === ty && mo === (tm! - 1) && dd === tdStr;
  });

  // Collapsed summary: anything reflective saved today?
  const reflectionSaved =
    (day?.journal?.length ?? 0) > 0 ||
    !!day?.gratitude ||
    Object.keys(todayPractices).length > 0;
  const summary = reflectionSaved ? 'saved' : '';

  const journalPrompt = mood === 'heavy' || mood === 'low'
    ? 'one sentence for the heavy part?'
    : todayMoments.length > 0
    ? 'what did the moment change?'
    : 'worth keeping?';

  const kindQuestionHint = `kind-q:${today}`;
  const showKindQuestion = !!state.aiConsent && !(state.hintsSeen ?? []).includes(kindQuestionHint);

  function handleTogglePractice(id: string) {
    const kind = practiceById(state, id)?.kind ?? 'custom';
    const wasLogged = !!todayPractices[id];
    setState((prev) => logPractice(prev, today, id));
    if (!wasLogged) onBroadcastMindful(kind);
  }

  function commitGratitude() {
    setState((prev) => setGratitude(prev, today, gratitudeText));
  }

  function handleSubmitJournal(e: React.FormEvent) {
    e.preventDefault();
    const text = journalText.trim();
    if (!text) return;
    setState((prev) => addJournalEntry(prev, today, text));
    setJournalText('');
  }

  function handleDeleteJournal(id: string) {
    setState((prev) => deleteJournalEntry(prev, today, id));
  }

  return (
    <div className="chiwit-deepen">
      <button
        type="button"
        className={`chiwit-deepen__toggle ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="chiwit-deepen__label">reflect on it</span>
        {!open && summary && <span className="chiwit-deepen__summary">{summary}</span>}
        <span className="chiwit-deepen__caret" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>

      {open && (
        <div className="chiwit-deepen__panel">
          <p className="chiwit-deepen__persona-note">no pressure — just what's true.</p>

          {/* Spirit-lane practices */}
          <div className="chiwit-today__lane chiwit-today__lane--spirit">
            <span className="chiwit-today__lane-label">steadying</span>
            <div className="chiwit-today__practices">
              {practices.map((p) => {
                const logged = !!todayPractices[p.id];
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`chiwit-today__practice ${logged ? 'is-done' : 'is-pending'}`}
                    onClick={() => handleTogglePractice(p.id)}
                    aria-pressed={logged}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Moment shortcuts */}
            <div className="chiwit-today__moment-row" aria-label="A moment?">
              <span>a moment?</span>
              <button type="button" onClick={() => onOpenMoment('breathe')}>breathe</button>
              <button type="button" onClick={() => onOpenMoment('five')}>name five</button>
              <button type="button" onClick={() => onOpenMoment('winddown')}>wind down</button>
            </div>

            {/* Gratitude one-liner */}
            <label className="chiwit-today__gratitude">
              <span className="chiwit-today__gratitude-label">something good today?</span>
              <input
                type="text"
                className="chiwit-today__gratitude-input"
                value={gratitudeText}
                onChange={(e) => setGratitudeText(e.target.value)}
                onBlur={commitGratitude}
                aria-label="something good today"
                placeholder=""
              />
            </label>
          </div>

          {/* Evening prompt */}
          {showEveningPrompt && (
            <p className="chiwit-today__evening-prompt">evening — anything worth keeping?</p>
          )}

          {/* Kind question — opt-in, dismissible */}
          {showKindQuestion && (
            <p className="chiwit-today__kind-question" data-testid="kind-question">
              {pickKindQuestion(state)}
              <button
                type="button"
                onClick={() => setState((prev) => markHintSeen(prev, kindQuestionHint))}
                aria-label="Dismiss question"
              >
                x
              </button>
            </p>
          )}

          {/* Journal */}
          <form className="chiwit-today__journal" onSubmit={handleSubmitJournal}>
            <label htmlFor={journalId} className="chiwit-today__journal-label">{journalPrompt}</label>
            <input
              id={journalId}
              type="text"
              className="chiwit-today__journal-input"
              value={journalText}
              onChange={(e) => setJournalText(e.target.value)}
              placeholder=""
              aria-label="Journal entry"
            />
          </form>

          {day?.journal && day.journal.length > 0 && (
            <ul className="chiwit-today__journal-entries">
              {day.journal.map((entry) => (
                <li key={entry.id} className="chiwit-today__journal-entry">
                  <span className="chiwit-today__journal-text">{entry.text}</span>
                  <button
                    type="button"
                    className="chiwit-today__journal-remove"
                    aria-label="Remove this note"
                    title="Remove this note"
                    onClick={() => handleDeleteJournal(entry.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Links to sheets */}
          <div className="chiwit-today__links chiwit-today__links--drawer">
            <button type="button" className="chiwit-today__quiet-link" onClick={onOpenVoice}>
              speak it
            </button>
            <button type="button" className="chiwit-today__quiet-link" onClick={onOpenTomorrow}>
              tomorrow
            </button>
            <button type="button" className="chiwit-today__quiet-link" onClick={onOpenYourWords}>
              your words
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Re-export momentToPractice so Today.tsx can call it for the MomentSheet callback
export { momentToPractice };
