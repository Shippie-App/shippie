import { useMemo } from 'react';
import type { ChiwitState, DayLog, MoodWord } from '../lib/store';
import { localDate } from '../lib/store';
import { computeObservations, weekRhythms } from '../lib/observations';
import { ObservationCard } from '../components/ObservationCard';

interface GardenProps {
  state: ChiwitState;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  onGoToday?: () => void;
}

const MOOD_HEIGHT: Record<MoodWord, number> = {
  heavy: 40,
  low: 50,
  okay: 64,
  light: 78,
  bright: 96,
};

const MOOD_COLOR: Record<MoodWord, string> = {
  heavy: '#B5472E',
  low: '#CC6147',
  okay: '#E0935F',
  light: '#E9A687',
  bright: '#E8B860',
};

function last14Days(): string[] {
  const dates: string[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    dates.push(localDate(d));
  }
  return dates;
}

function formatShortDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  const day = d.getDate();
  const month = d.toLocaleDateString('en-GB', { month: 'short' }).toLowerCase();
  return `${day} ${month}`;
}

export function Garden({ state, setState, onGoToday }: GardenProps) {
  const dates = useMemo(() => last14Days(), []);
  const observations = useMemo(
    () => computeObservations(state.days, state.ambient, state.dismissedObservations),
    [state.days, state.ambient, state.dismissedObservations]
  );

  function dismiss(id: string) {
    setState((prev) => ({
      ...prev,
      dismissedObservations: [...prev.dismissedObservations, id],
    }));
  }

  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];

  // Count logged days total
  const totalLogged = Object.keys(state.days).length;

  const rhythms = useMemo(() => weekRhythms(state.days), [state.days]);
  const momentCount = useMemo(() => {
    const visibleDates = new Set(dates);
    return (state.moments ?? []).filter((moment) => visibleDates.has(localDate(new Date(moment.at)))).length;
  }, [dates, state.moments]);
  const rhythmParts: string[] = [];
  if (rhythms.restedNights > 0) rhythmParts.push(`${rhythms.restedNights} ${rhythms.restedNights === 1 ? 'night' : 'nights'} of rest`);
  if (rhythms.movedDays > 0) rhythmParts.push(`moved ${rhythms.movedDays} ${rhythms.movedDays === 1 ? 'day' : 'days'}`);
  if (rhythms.glasses > 0) rhythmParts.push(`${rhythms.glasses} ${rhythms.glasses === 1 ? 'glass' : 'glasses'}`);
  if (rhythms.notesKept > 0) rhythmParts.push(`${rhythms.notesKept} ${rhythms.notesKept === 1 ? 'note' : 'notes'} kept`);
  if (rhythms.practiceDays > 0) rhythmParts.push(`${rhythms.practiceDays} ${rhythms.practiceDays === 1 ? 'practice' : 'practices'}`);
  if (momentCount > 0) rhythmParts.push(`${momentCount} ${momentCount === 1 ? 'moment' : 'moments'}`);

  return (
    <div className="chiwit-screen chiwit-garden">
      <h2 className="chiwit-garden__title">your patterns</h2>
      <p className="chiwit-garden__subtitle">
        {totalLogged} {totalLogged === 1 ? 'day' : 'days'} checked in · all on this phone
      </p>

      {rhythmParts.length > 0 && (
        <p className="chiwit-garden__rhythms-line">
          this week — {rhythmParts.join(' · ')}
        </p>
      )}

      {/* 14-day arc */}
      <div className="chiwit-garden__arc-wrap">
        <div className="chiwit-garden__arc">
          {dates.map((date) => {
            const day: DayLog | undefined = state.days[date];
            const mood = day?.mood;

            if (!mood) {
              return (
                <div key={date} className="chiwit-garden__arc-day chiwit-garden__arc-day--empty">
                  <div className="chiwit-garden__arc-dot" />
                </div>
              );
            }

            const height = MOOD_HEIGHT[mood];
            const color = MOOD_COLOR[mood];

            return (
              <div key={date} className="chiwit-garden__arc-day">
                <div
                  className="chiwit-garden__arc-bar"
                  style={{ height: `${height}px`, background: color }}
                  title={`${formatShortDate(date)} — ${mood}`}
                />
              </div>
            );
          })}
        </div>
        <div className="chiwit-garden__arc-labels">
          <span>{firstDate ? formatShortDate(firstDate) : ''}</span>
          <span className="chiwit-garden__arc-quiet">quiet days are left blank</span>
          <span>today</span>
        </div>
        {totalLogged === 0 && (
          <p className="chiwit-garden__arc-hint">
            log a mood on Today and your pattern starts here.
          </p>
        )}
      </div>

      {/* Patterns micro-copy — honest about what feeds them */}
      <p className="chiwit-garden__patterns-note">
        patterns grow from what you log here, over time.
        {observations.length === 0
          ? ' keep checking in and they\'ll start to appear.'
          : null}
        {' '}richer patterns — like how coffee might affect your sleep — can grow when you connect
        other Shippie apps.
      </p>

      {/* Observation cards */}
      {observations.length > 0 && (
        <div className="chiwit-garden__observations">
          {observations.map((obs) => (
            <ObservationCard key={obs.id} observation={obs} onDismiss={dismiss} />
          ))}
        </div>
      )}

      {/* Legend — describes the mood arc above */}
      <div className="chiwit-garden__legend">
        <span className="chiwit-garden__legend-ramp" aria-hidden="true" />
        <span>each bar is a day's mood — heavier days sit low and coral, lighter days rise warm and gold</span>
      </div>

      {onGoToday && (
        <button type="button" className="chiwit-garden__bridge" onClick={onGoToday}>
          {totalLogged === 0 ? 'start with today' : 'check in today'} →
        </button>
      )}
    </div>
  );
}
