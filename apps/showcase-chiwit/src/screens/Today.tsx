// Today screen — mood-first check-in, three optional deepens, coach moment.
//
// The 943-line monolith is decomposed into:
//   CheckInMood    — friendly question + 5 mood words + context chips
//   CoachMoment    — adaptive guidance + one embedded path step
//   DeepenLittleThings — collapsed: med / water / movement / sleep
//   DeepenReflect      — collapsed: practices / gratitude / journal
//   DeepenBody         — collapsed: energy / symptoms
//
// All store writes go through canonical actions in lib/store.ts and
// lib/practices.ts — no inline re-implementation.

import { useEffect, useState } from 'react';
import type { ChiwitState, MoodWord, DayLog } from '../lib/store';
import { localDate, recordMoment, todayLocal } from '../lib/store';
import { checkInState } from '../lib/checkin';
import { logPractice, momentToPractice } from '../lib/practices';
import { computeObservations } from '../lib/observations';
import { personaById } from '../lib/coach';
import { pluralize } from '../lib/text';
import { Stem } from '../components/Stem';
import { CheckInMood } from '../components/checkin/CheckInMood';
import { CoachMoment } from '../components/checkin/CoachMoment';
import { DeepenLittleThings } from '../components/checkin/DeepenLittleThings';
import { DeepenReflect } from '../components/checkin/DeepenReflect';
import { DeepenBody } from '../components/checkin/DeepenBody';
import { VoiceSheet } from '../sheets/Voice';
import { TomorrowSheet } from '../sheets/Tomorrow';
import { YourWordsSheet } from '../sheets/YourWords';
import { MomentSheet, type MomentMode } from '../sheets/Moment';
import type { ShippieIframeSdk } from '@shippie/iframe-sdk';

interface TodayProps {
  state: ChiwitState;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  onBroadcastMood: (word: MoodWord, note?: string) => void;
  onBroadcastHydration: () => void;
  onBroadcastSleep: (hours: number) => void;
  onBroadcastMovement: () => void;
  onBroadcastMindful: (kind: string) => void;
  onBroadcastSymptom: (label: string) => void;
  onBroadcastEnergy: (word: string) => void;
  shippie: ShippieIframeSdk;
  onGoPath?: () => void;
  onGoData?: () => void;
}

function greeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'morning.';
  if (h >= 12 && h < 17) return 'afternoon.';
  if (h >= 17 && h < 22) return 'evening.';
  return 'late.';
}

function formatDate(countThisWeek: number): React.ReactNode {
  const now = new Date();
  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'];
  const dayName = dayNames[now.getDay()];
  const day = now.getDate();
  const month = monthNames[now.getMonth()];

  if (countThisWeek === 0) {
    return (
      <>
        {dayName} {day} {month} ·{' '}
        <span className="chiwit-today__date-quiet">a fresh week</span>
      </>
    );
  }
  return (
    <>
      {dayName} {day} {month} ·{' '}
      <span className="chiwit-today__date-highlight">
        {checkInCountLabel(countThisWeek)}
      </span>
    </>
  );
}

/**
 * A check-in is any day this week with a mood or a small thing logged — so
 * the copy says "check-in", not "day of little things" (which read wrong
 * after a mood-only day). See weekDaysLogged for the count.
 */
export function checkInCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'check-in' : 'check-ins'} this week`;
}

export function weekDaysLogged(days: Record<string, DayLog>, ref: Date = new Date()): number {
  const now = ref;
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  let count = 0;
  for (const [dateStr, day] of Object.entries(days)) {
    const d = new Date(dateStr + 'T00:00:00');
    if (d >= startOfWeek && d <= endOfWeek) {
      if (Object.values(day.things).length > 0 || day.mood) count++;
    }
  }
  return count;
}

function yesterdayDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localDate(d);
}

const HOUR_WORDS: Record<number, string> = {
  1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five',
  6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten',
  11: 'eleven', 12: 'twelve',
};

function yesterdayRecap(day: DayLog | undefined): string | null {
  if (!day) return null;
  const parts: string[] = [];
  if (day.mood) parts.push(day.mood);
  if (day.things['movement']?.action === 'done') parts.push('a walk');
  const sleep = day.things['sleep'];
  if (sleep?.action === 'done') {
    const m = (sleep.detail ?? '').match(/^([\d.]+)h/);
    if (m?.[1]) {
      const whole = Math.round(parseFloat(m[1]));
      parts.push(`${HOUR_WORDS[whole] ?? whole} hours' sleep`);
    }
  }
  const water = day.things['water'];
  const wc = water?.action === 'done' ? (water.count ?? 0) : 0;
  if (wc > 0) parts.push(`${wc} ${wc === 1 ? 'glass' : 'glasses'}`);
  if (parts.length === 0) return null;
  return `yesterday — ${parts.join(' · ')}`;
}

function softenObservation(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1).replace(/\.\s*$/, '');
}

function checkInFooter(moodSet: boolean, itemCount: number, extraCount: number): string {
  if (!moodSet && itemCount === 0) return 'the day is still open';
  if (!moodSet) return itemCount === 1 ? 'one little thing — a start' : `${itemCount} little things noted`;
  if (itemCount === 0 && extraCount === 0) return 'you checked in. the day is yours.';
  const base = itemCount === 1
    ? 'one little thing — a start'
    : itemCount === 2
    ? 'two little things today — they add up'
    : itemCount === 3
    ? "three things. you're doing it."
    : itemCount >= 4
    ? 'all the basics, quietly done.'
    : 'you checked in. the day is yours.';
  if (extraCount === 0) return base;
  return `${base} plus ${extraCount === 1 ? 'one thing that matters to you' : `${extraCount} things that matter to you`}.`;
}

function thingsCount(day: DayLog | undefined): number {
  if (!day) return 0;
  let count = 0;
  if (day.things['medication']) count++;
  const water = day.things['water'];
  if (water?.action === 'done' && (water.count ?? 0) >= 1) count++;
  if (day.things['movement']?.action === 'done') count++;
  if (day.things['sleep']?.action === 'done') count++;
  return count;
}

function extraCareCount(day: DayLog | undefined): number {
  if (!day) return 0;
  return Object.keys(day.things).filter((key) => key === 'presence' || key.startsWith('custom:')).length;
}

export function Today({
  state,
  setState,
  onBroadcastMood,
  onBroadcastHydration,
  onBroadcastSleep,
  onBroadcastMovement,
  onBroadcastMindful,
  onBroadcastSymptom,
  onBroadcastEnergy,
  onGoPath,
  onGoData,
}: TodayProps) {
  const today = todayLocal();
  const day = state.days[today];
  const mood = day?.mood;
  const notedWords = day?.words ?? [];

  const nothingLoggedToday =
    !mood &&
    !day?.journal?.length &&
    Object.keys(day?.things ?? {}).length === 0 &&
    notedWords.length === 0;
  const showEveningPrompt = new Date().getHours() >= 19 && nothingLoggedToday;

  const [showVoice, setShowVoice] = useState(false);
  const [showTomorrow, setShowTomorrow] = useState(false);
  const [showYourWords, setShowYourWords] = useState(false);
  const [momentMode, setMomentMode] = useState<MomentMode | null>(null);
  const [subNav, setSubNav] = useState<'today' | 'tomorrow' | 'yourwords'>('today');
  // Accordion: only one deepen open at a time (opening one collapses the rest).
  const [openDeepen, setOpenDeepen] = useState<'little' | 'reflect' | 'body' | null>(null);
  const toggleDeepen = (key: 'little' | 'reflect' | 'body') =>
    setOpenDeepen((cur) => (cur === key ? null : key));

  // Keep gratitude field in sync if day rolls over
  useEffect(() => {}, [today]); // eslint-disable-line react-hooks/exhaustive-deps

  const coreCount = thingsCount(day);
  const extraCount = extraCareCount(day);
  const allCoreDone = coreCount >= 4;
  const weekCount = weekDaysLogged(state.days);
  const latestLetter = [...state.letters].sort((a, b) => b.weekEnding.localeCompare(a.weekEnding))[0];

  const recap = yesterdayRecap(state.days[yesterdayDate()]);
  const topObservation = computeObservations(state.days, state.ambient, state.dismissedObservations)[0];
  const notice = topObservation ? softenObservation(topObservation.text) : null;

  const { moodSet } = checkInState(day);
  const persona = personaById(state.coachPersona ?? 'gentle');

  function handleSubNav(sub: 'today' | 'tomorrow' | 'yourwords') {
    setSubNav(sub);
    if (sub === 'tomorrow') { setShowTomorrow(true); setShowVoice(false); setShowYourWords(false); }
    if (sub === 'yourwords') { setShowYourWords(true); setShowVoice(false); setShowTomorrow(false); }
    if (sub === 'today') { setShowTomorrow(false); setShowVoice(false); setShowYourWords(false); }
  }

  function finishMoment(mode: MomentMode) {
    const { practiceId, kind } = momentToPractice(mode);
    setState((prev) => recordMoment(prev, mode));
    if (!day?.practices?.[practiceId]) {
      setState((prev) => logPractice(prev, today, practiceId));
      onBroadcastMindful(kind);
    }
    setMomentMode(null);
  }

  return (
    <div className="chiwit-screen chiwit-today">
      <div className="chiwit-today__main">
        <p className="chiwit-today__greeting">{greeting()}</p>
        <p className="chiwit-today__date">{formatDate(weekCount)}</p>

        {/* Yesterday recap + pattern notice */}
        {(recap || notice) && (
          <p className="chiwit-today__yesterday">
            {recap && <>{recap}.{notice ? ' ' : ''}</>}
            {notice && <span className="chiwit-today__yesterday-notice">{notice}.</span>}
          </p>
        )}

        {/* ── Mood-first check-in ─────────────────────────────────────── */}
        <CheckInMood
          state={state}
          today={today}
          setState={setState}
          onSetMood={(word) => onBroadcastMood(word)}
        />

        {/* ── Coach moment (post-mood) ─────────────────────────────────── */}
        <CoachMoment
          state={state}
          setState={setState}
          today={today}
          onGoPath={onGoPath}
        />

        {/* ── Three optional deepens ──────────────────────────────────── */}
        <div className="chiwit-deepens">
          <DeepenLittleThings
            state={state}
            today={today}
            setState={setState}
            onBroadcastHydration={onBroadcastHydration}
            onBroadcastSleep={onBroadcastSleep}
            onBroadcastMovement={onBroadcastMovement}
            open={openDeepen === 'little'}
            onToggle={() => toggleDeepen('little')}
          />
          <DeepenReflect
            key={today}
            state={state}
            today={today}
            mood={mood}
            setState={setState}
            onBroadcastMindful={onBroadcastMindful}
            onOpenVoice={() => setShowVoice(true)}
            onOpenTomorrow={() => handleSubNav('tomorrow')}
            onOpenYourWords={() => handleSubNav('yourwords')}
            onOpenMoment={(mode) => setMomentMode(mode)}
            showEveningPrompt={showEveningPrompt}
            open={openDeepen === 'reflect'}
            onToggle={() => toggleDeepen('reflect')}
          />
          <DeepenBody
            state={state}
            today={today}
            setState={setState}
            onBroadcastEnergy={onBroadcastEnergy}
            onBroadcastSymptom={onBroadcastSymptom}
            open={openDeepen === 'body'}
            onToggle={() => toggleDeepen('body')}
          />
        </div>

        {/* Adopted words — small "more" affordance, stays in Today */}
        {state.adoptedWords.length > 0 && (
          <div className="chiwit-today__adopted-words">
            {state.adoptedWords.map((word) => {
              const noted = notedWords.includes(word);
              return (
                <button
                  key={word}
                  type="button"
                  className={`chiwit-today__adopted-word ${noted ? 'is-noted' : ''}`}
                  onClick={() => setState((prev) => {
                    const days = { ...prev.days };
                    const existing = days[today] ?? { date: today, things: {}, journal: [] };
                    const cur = existing.words ?? [];
                    days[today] = {
                      ...existing,
                      words: cur.includes(word) ? cur.filter((w) => w !== word) : [...cur, word],
                    };
                    return { ...prev, days };
                  })}
                  aria-pressed={noted}
                >
                  {word}
                </button>
              );
            })}
          </div>
        )}

        {/* Stem flourish */}
        {coreCount > 0 && (
          <Stem thingsCount={coreCount} allDone={allCoreDone} />
        )}

        {/* Footer — persona voice + gentle status */}
        <p className="chiwit-today__footer">
          {checkInFooter(moodSet, coreCount, extraCount)}
        </p>
        <p className="chiwit-today__footer-persona">{persona.sample}</p>

        {/* Quiet settings surface — data & export lives here, not in the nav */}
        {onGoData && (
          <button type="button" className="chiwit-today__settings-link" onClick={onGoData}>
            your data & export
          </button>
        )}
      </div>

      {/* Aside */}
      <aside className="chiwit-today__context" aria-label="Today context">
        <div>
          <span className="chiwit-today__context-kicker">today</span>
          <strong>{moodSet ? 'checked in' : 'not yet'}</strong>
          <span>{checkInFooter(moodSet, coreCount, extraCount)}</span>
        </div>
        <div>
          <span className="chiwit-today__context-kicker">week</span>
          <strong>{weekCount === 0 ? 'fresh week' : pluralize(weekCount, 'day active', 'days active')}</strong>
          <span>{latestLetter ? 'latest letter is ready on this phone' : 'your first letter builds from local logs'}</span>
        </div>
        <div>
          <span className="chiwit-today__context-kicker">next</span>
          <strong>{mood ? 'deepen when you like' : 'how are you today?'}</strong>
          <span>one tap is enough; detail can wait.</span>
        </div>
      </aside>

      {/* Sheets */}
      {showVoice && (
        <VoiceSheet onClose={() => setShowVoice(false)} setState={setState} />
      )}
      {showTomorrow && (
        <TomorrowSheet
          state={state}
          setState={setState}
          onClose={() => { setShowTomorrow(false); setSubNav('today'); }}
          onNavigate={(sub) => {
            if (sub === 'today') { setShowTomorrow(false); setSubNav('today'); }
            if (sub === 'yourwords') { setShowTomorrow(false); setShowYourWords(true); setSubNav('yourwords'); }
          }}
        />
      )}
      {showYourWords && (
        <YourWordsSheet
          state={state}
          setState={setState}
          onClose={() => { setShowYourWords(false); setSubNav('today'); }}
        />
      )}
      {momentMode && (
        <MomentSheet
          mode={momentMode}
          onClose={() => setMomentMode(null)}
          onDone={finishMoment}
        />
      )}

      {subNav !== 'today' && (
        <div style={{ display: 'none' }} aria-hidden="true" data-subnav={subNav} />
      )}
    </div>
  );
}
