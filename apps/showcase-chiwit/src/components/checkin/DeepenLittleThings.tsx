// DeepenLittleThings — "log a little thing"
//
// Collapsed by default. Contains the four habit trackers (medication, water,
// movement, sleep + stepper) plus custom things.
// Writes to DayLog using the canonical store actions from lib/store.ts —
// no inline re-implementation of write logic.

import { useState } from 'react';
import type { ChiwitState } from '../../lib/store';
import { pluralize } from '../../lib/text';
import {
  cycleMed,
  incrementWater,
  toggleMovementEntry,
  toggleSleepEntry,
  setSleepHours,
  sleepHoursOf,
  SLEEP_MIN,
  SLEEP_MAX,
  removeCustomThing,
  upsertCustomThing,
} from '../../lib/store';

const HOUR_WORDS: Record<number, string> = {
  1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five',
  6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten',
  11: 'eleven', 12: 'twelve',
};

function sleepLabel(detail: string | undefined): string {
  if (!detail) return 'sleep, noted.';
  const m = detail.match(/^([\d.]+)h/);
  if (m?.[1]) {
    const hours = parseFloat(m[1]);
    const whole = Math.round(hours);
    const word = HOUR_WORDS[whole] ?? String(whole);
    return `${word} hours of sleep, give or take.`;
  }
  return 'sleep, noted.';
}

function waterLabel(count: number): React.ReactNode {
  if (count === 0) return <em>no water yet — even one glass counts.</em>;
  if (count === 1) return 'one glass of water, so far.';
  if (count === 2) return 'two glasses of water today.';
  return `${count} glasses of water today.`;
}

interface DeepenLittleThingsProps {
  state: ChiwitState;
  today: string;
  setState: React.Dispatch<React.SetStateAction<ChiwitState>>;
  onBroadcastHydration: () => void;
  onBroadcastSleep: (hours: number) => void;
  onBroadcastMovement: () => void;
  /** Controlled accordion: open state + toggle, lifted to Today. */
  open: boolean;
  onToggle: () => void;
}

export function DeepenLittleThings({
  state,
  today,
  setState,
  onBroadcastHydration,
  onBroadcastSleep,
  onBroadcastMovement,
  open,
  onToggle,
}: DeepenLittleThingsProps) {
  const [customThingText, setCustomThingText] = useState('');

  const day = state.days[today];
  const medEntry = day?.things['medication'];
  const waterEntry = day?.things['water'];
  const waterCount = waterEntry?.action === 'done' ? (waterEntry.count ?? 0) : 0;
  const hasMoved = day?.things['movement']?.action === 'done';
  const hasSleep = day?.things['sleep']?.action === 'done';
  const medDone = medEntry?.action === 'done';
  const medSkipped = medEntry?.action === 'skipped';
  const sleepHours = sleepHoursOf(day);
  const sleepDetail = day?.things['sleep']?.detail;

  // Collapsed summary: how many little things are logged today.
  const loggedCount = Object.values(day?.things ?? {}).filter((t) => t.action === 'done').length;
  const summary = loggedCount > 0 ? pluralize(loggedCount, 'small thing') : '';

  function handleIncrementWater() {
    setState((prev) => incrementWater(prev, today));
    onBroadcastHydration();
  }

  function handleCycleMed() {
    setState((prev) => cycleMed(prev, today));
  }

  function handleToggleMovement() {
    setState((prev) => {
      const result = toggleMovementEntry(prev, today);
      if (result.added) onBroadcastMovement();
      return result.state;
    });
  }

  function handleToggleSleep() {
    setState((prev) => {
      const result = toggleSleepEntry(prev, today);
      if (result.added) onBroadcastSleep(sleepHours);
      return result.state;
    });
  }

  function handleSetSleepHours(hours: number) {
    setState((prev) => setSleepHours(prev, today, hours));
    onBroadcastSleep(Math.min(SLEEP_MAX, Math.max(SLEEP_MIN, Math.round(hours * 2) / 2)));
  }

  function handleToggleCustomThing(id: string) {
    const key = `custom:${id}`;
    setState((prev) => {
      const days = { ...prev.days };
      const existing = days[today] ?? { date: today, things: {}, journal: [] };
      const things = { ...existing.things };
      if (things[key]?.action === 'done') {
        delete things[key];
      } else {
        const label = (prev.customThings ?? []).find((t) => t.id === id)?.label ?? id;
        things[key] = { kind: key, action: 'done', detail: label, at: Date.now() };
      }
      days[today] = { ...existing, things };
      return { ...prev, days };
    });
  }

  function handleAddCustomThing(e: React.FormEvent) {
    e.preventDefault();
    const label = customThingText.trim();
    if (!label) return;
    const id = `thing-${crypto.randomUUID()}`;
    setState((prev) => upsertCustomThing(prev, { id, label }));
    setCustomThingText('');
  }

  return (
    <div className="chiwit-deepen">
      <button
        type="button"
        className={`chiwit-deepen__toggle ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="chiwit-deepen__label">log a little thing</span>
        {!open && summary && <span className="chiwit-deepen__summary">{summary}</span>}
        <span className="chiwit-deepen__caret" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>

      {open && (
        <div className="chiwit-deepen__panel">
          <p className="chiwit-deepen__persona-note">small things add up — anything counts.</p>

          <div className="chiwit-today__habits">
            {/* Medication */}
            <button
              type="button"
              className={`chiwit-today__prose-line chiwit-today__habit-line ${medDone ? 'is-done' : medSkipped ? 'is-skipped' : 'is-pending'}`}
              onClick={handleCycleMed}
            >
              {medDone
                ? 'your meds, taken with breakfast.'
                : medSkipped
                ? 'your meds — skipped today. noted, nothing more.'
                : <em>your meds — whenever you're ready.</em>}
            </button>

            {/* Water */}
            <button
              type="button"
              className={`chiwit-today__prose-line chiwit-today__habit-line ${waterCount > 0 ? 'is-done' : 'is-pending'}`}
              onClick={handleIncrementWater}
            >
              {waterLabel(waterCount)}
            </button>

            {/* Movement */}
            <button
              type="button"
              className={`chiwit-today__prose-line chiwit-today__habit-line ${hasMoved ? 'is-done' : 'is-pending'}`}
              onClick={handleToggleMovement}
            >
              {hasMoved
                ? 'you walked. it counted.'
                : <em>no walk yet — even a short one counts.</em>}
            </button>

            {/* Sleep */}
            <button
              type="button"
              className={`chiwit-today__prose-line chiwit-today__habit-line ${hasSleep ? 'is-done' : 'is-pending'}`}
              onClick={handleToggleSleep}
            >
              {hasSleep
                ? sleepLabel(sleepDetail)
                : <em>sleep, not logged. no rush.</em>}
            </button>

            {/* Sleep hours stepper */}
            {hasSleep && (
              <div className="chiwit-today__sleep-stepper">
                <button
                  type="button"
                  className="chiwit-today__stepper-btn"
                  onClick={() => handleSetSleepHours(sleepHours - 0.5)}
                  disabled={sleepHours <= SLEEP_MIN}
                  aria-label="less sleep"
                >
                  −
                </button>
                <span className="chiwit-today__stepper-value">{sleepHours}h</span>
                <button
                  type="button"
                  className="chiwit-today__stepper-btn"
                  onClick={() => handleSetSleepHours(sleepHours + 0.5)}
                  disabled={sleepHours >= SLEEP_MAX}
                  aria-label="more sleep"
                >
                  +
                </button>
              </div>
            )}
          </div>

          {/* Custom things */}
          <div className="chiwit-today__custom-things">
            {(state.customThings ?? []).map((thing) => {
              const logged = day?.things[`custom:${thing.id}`]?.action === 'done';
              return (
                <span key={thing.id} className="chiwit-today__custom-wrap">
                  <button
                    type="button"
                    className={`chiwit-today__custom-thing ${logged ? 'is-done' : ''}`}
                    onClick={() => handleToggleCustomThing(thing.id)}
                    aria-pressed={logged}
                  >
                    {thing.label}
                  </button>
                  <button
                    type="button"
                    className="chiwit-today__custom-remove"
                    onClick={() => setState((prev) => removeCustomThing(prev, thing.id))}
                    aria-label={`Remove ${thing.label}`}
                  >
                    x
                  </button>
                </span>
              );
            })}
            <form className="chiwit-today__custom-add" onSubmit={handleAddCustomThing}>
              <input
                value={customThingText}
                onChange={(e) => setCustomThingText(e.target.value)}
                placeholder="add your own small thing"
              />
              <button type="submit" aria-label="add custom thing">+</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
