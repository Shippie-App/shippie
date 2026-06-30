// CheckInMood — the primary check-in surface.
//
// Friendly question first ("how are you today?"); 5 mood words; optional
// context chips (only after mood is set); bad-day mode button.
// The coach reaction line lives in CoachMoment; this component just handles
// mood entry.

import type { ChiwitState, MoodWord } from '../../lib/store';
import { markHintSeen, setDayMood, setDayMoodContext, logPresence } from '../../lib/store';
import { checkInState } from '../../lib/checkin';
import { LotusMark } from '../LotusMark.tsx';

const MOOD_WORDS: MoodWord[] = ['heavy', 'low', 'okay', 'light', 'bright'];
const MOOD_CONTEXTS = ['work', 'body', 'sleep', 'people', 'quiet'];
const MOOD_HINT_ID = 'mood-words';

interface CheckInMoodProps {
  state: ChiwitState;
  today: string;
  onSetMood: (word: MoodWord) => void;   // caller handles broadcast side-effect
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
}

export function CheckInMood({ state, today, onSetMood, setState }: CheckInMoodProps) {
  const day = state.days[today];
  const mood = day?.mood;
  const moodContext = day?.moodContext;
  const presenceLogged = day?.things['presence']?.action === 'done';
  const showHint = !mood && !(state.hintsSeen ?? []).includes(MOOD_HINT_ID);
  const { gentleNudge } = checkInState(day);

  function chooseMood(word: MoodWord) {
    setState((prev) => markHintSeen(setDayMood(prev, today, word), MOOD_HINT_ID));
    onSetMood(word);
  }

  function chooseContext(ctx: string) {
    setState((prev) => setDayMoodContext(prev, today, ctx));
  }

  function handlePresence() {
    setState((prev) => logPresence(prev, today));
  }

  function dismissHint() {
    setState((prev) => markHintSeen(prev, MOOD_HINT_ID));
  }

  return (
    <div className="chiwit-checkin-mood">
      {/* Friendly question — the only "prompt", with the quiet lotus presence */}
      <div className="chiwit-checkin-mood__header">
        <LotusMark size={20} className="chiwit-checkin-mood__lotus" />
        <p className="chiwit-today__plain-intro">{gentleNudge}</p>
      </div>

      {/* Mood words */}
      <p className="chiwit-today__prose-line chiwit-today__mood-line">
        {MOOD_WORDS.map((word, i) => (
          <span key={word}>
            {i > 0 && <span className="chiwit-today__dot"> · </span>}
            <button
              type="button"
              className={`chiwit-today__mood-word ${mood === word ? 'is-selected' : ''}`}
              onClick={() => chooseMood(word)}
              aria-pressed={mood === word}
            >
              {word}
            </button>
          </span>
        ))}
      </p>

      {showHint && (
        <p className="chiwit-today__hint">
          closest is enough.
          <button type="button" onClick={dismissHint} aria-label="Dismiss hint">x</button>
        </p>
      )}

      {/* Mood context chips — only after mood is chosen */}
      {mood && (
        <div className="chiwit-today__mood-context">
          {MOOD_CONTEXTS.map((ctx) => (
            <button
              key={ctx}
              type="button"
              className={`chiwit-today__context-chip ${moodContext === ctx ? 'is-active' : ''}`}
              onClick={() => chooseContext(ctx)}
              aria-pressed={moodContext === ctx}
            >
              {ctx}
            </button>
          ))}
        </div>
      )}

      {/* Bad day mode — gentle, always available */}
      <button
        type="button"
        className={`chiwit-today__bad-day ${presenceLogged ? 'is-done' : ''}`}
        onClick={handlePresence}
      >
        {presenceLogged ? "you're here. that's logged." : "bad day mode — i'm here"}
      </button>
    </div>
  );
}
