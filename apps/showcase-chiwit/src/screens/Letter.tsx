import { useEffect, useMemo, useState } from 'react';
import type { ChiwitState, MoodWord } from '../lib/store';
import { localDate, markHintSeen } from '../lib/store';
import { weeklyReflection } from '../lib/reflection';
import { LotusMark } from '../components/LotusMark.tsx';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';

interface LetterProps {
  state: ChiwitState;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  shippie?: Pick<ShippieIframeSdk, 'ai'>;
}

const AI_OFFER_HINT = 'ai-reflection-offer';

const MOOD_HEIGHT_MINI: Record<MoodWord, number> = {
  heavy: 15,
  low: 20,
  okay: 28,
  light: 35,
  bright: 42,
};

const MOOD_COLOR_MINI: Record<MoodWord, string> = {
  heavy: '#CC6147',
  low: '#CC6147',
  okay: '#E9A687',
  light: '#E9A687',
  bright: '#E9A687',
};

/**
 * Label a letter by the full week it covers, e.g. "week of 21–27 jun".
 * `weekEnding` is the Saturday; the week runs from the prior Sunday. Showing
 * only the start date read as a single stale day — the range is clearer.
 */
export function formatWeekLabel(weekEnding: string): string {
  const end = new Date(weekEnding + 'T00:00:00');
  const start = new Date(end);
  start.setDate(end.getDate() - 6);
  const sameMonth = start.getMonth() === end.getMonth();
  const startStr = start
    .toLocaleDateString('en-GB', sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })
    .toLowerCase();
  const endStr = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toLowerCase();
  return `week of ${startStr}–${endStr}`;
}

export function Letter({ state, setState, shippie }: LetterProps) {
  const sortedLetters = useMemo(
    () => [...state.letters].sort((a, b) => b.weekEnding.localeCompare(a.weekEnding)),
    [state.letters]
  );

  const latest = sortedLetters[0];
  const earlier = sortedLetters.slice(1);

  const today = localDate();

  // Opt-in calm-companion reflection. Defaults to the deterministic letter
  // body; only calls AI when the user has consented AND the SDK is present.
  const [reflection, setReflection] = useState<{ text: string; source: 'ai' | 'local' } | null>(null);
  const [reflecting, setReflecting] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!latest || !state.aiConsent || !shippie) { setReflection(null); return; }
    setReflecting(true);
    weeklyReflection(shippie, state, latest.weekEnding)
      .then((r) => { if (alive) { setReflection(r); setReflecting(false); } })
      .catch(() => { if (alive) setReflecting(false); });
    return () => { alive = false; };
  }, [latest?.weekEnding, state.aiConsent, shippie]); // eslint-disable-line react-hooks/exhaustive-deps

  const showAiOffer = !state.aiConsent && !(state.hintsSeen ?? []).includes(AI_OFFER_HINT);
  // When consented + AI available, show the reflection; otherwise the deterministic letter.
  const letterBody = reflection?.source === 'ai' ? reflection.text : latest?.body;

  return (
    <div className="chiwit-screen chiwit-letter">
      <div className="chiwit-letter__head">
        <LotusMark size={24} className="chiwit-letter__lotus" />
        <h2 className="chiwit-letter__title">your week in a letter</h2>
      </div>
      <p className="chiwit-letter__subtitle">
        {latest ? formatWeekLabel(latest.weekEnding) : today} ·{' '}
        {reflection?.source === 'ai' ? 'a gentle reflection' : 'written on this phone'}
      </p>

      {showAiOffer && (
        <p className="chiwit-letter__ai-offer">
          a gentle reflection can be written for you — opt in any time from your data.
          <button
            type="button"
            onClick={() => setState((prev) => markHintSeen(prev, AI_OFFER_HINT))}
            aria-label="Dismiss"
          >
            x
          </button>
        </p>
      )}

      {latest ? (
        <>
          {/* Mini mood arc */}
          <div className="chiwit-letter__arc">
            {latest.arc.map((mood, i) => {
              if (!mood) {
                return <div key={i} className="chiwit-letter__arc-dot" />;
              }
              return (
                <div
                  key={i}
                  className="chiwit-letter__arc-bar"
                  style={{
                    height: `${MOOD_HEIGHT_MINI[mood]}px`,
                    background: MOOD_COLOR_MINI[mood],
                  }}
                />
              );
            })}
          </div>

          {/* Letter body — deterministic by default; AI reflection when opted in */}
          <div className="chiwit-letter__card">
            {reflecting && !reflection ? (
              <p className="chiwit-letter__body chiwit-letter__body--loading">reading your week…</p>
            ) : (
              <p className="chiwit-letter__body">{letterBody}</p>
            )}
          </div>

          {/* Stat pills */}
          {latest.pills.length > 0 && (
            <div className="chiwit-letter__pills">
              {latest.pills.map((pill) => (
                <span key={pill} className="chiwit-letter__pill">{pill}</span>
              ))}
            </div>
          )}

          {/* Lock meta */}
          <div className="chiwit-letter__lock">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <rect x="2.5" y="6" width="9" height="7" rx="1.5" stroke="#9E988A" strokeWidth="1" />
              <path d="M4.5 6V4.5a2.5 2.5 0 015 0V6" stroke="#9E988A" strokeWidth="1" strokeLinecap="round" />
            </svg>
            <span>composed entirely from your local data · never sent anywhere</span>
          </div>
        </>
      ) : (
        <div className="chiwit-letter__empty">
          <p>your first letter will arrive after a full week of logging.</p>
          <p className="chiwit-letter__empty-hint">come back on sunday.</p>
        </div>
      )}

      {/* Earlier letters */}
      {earlier.length > 0 && (
        <div className="chiwit-letter__archive">
          <p className="chiwit-letter__archive-label">EARLIER LETTERS</p>
          <ul className="chiwit-letter__archive-list">
            {earlier.map((letter) => (
              <li key={letter.id} className="chiwit-letter__archive-item">
                <span className="chiwit-letter__archive-date">
                  {formatWeekLabel(letter.weekEnding)}
                </span>
                {letter.pills.length > 0 && (
                  <span className="chiwit-letter__archive-pills">
                    {letter.pills.join(' · ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
