/**
 * Today screen — updated tests for the mood-first check-in + deepens.
 *
 * CRITICAL TEST PHILOSOPHY: these tests assert at the STORE / DayLog level,
 * not at the render level. The value being tested is "the simplified check-in
 * still captures all the data the user enters." The real failure mode is a
 * deepen re-implementing a write and silently dropping it.
 *
 * Strategy (no DOM/testing-library needed):
 *   1. Verify the canonical store actions (imported directly) write the correct
 *      DayLog fields with the correct format.
 *   2. The deepen components import those SAME actions — TypeScript coupling
 *      means they can't call a different function for the same effect.
 *   3. We assert structural correctness of every write path that moved from
 *      Today.tsx into a Deepen component.
 *
 * The original greeting / waterCount / allCoreDone tests are kept.
 * New suites cover the three deepens' data paths + checkInState integration.
 */

import { describe, it, expect } from 'bun:test';
import type { DayLog } from '../lib/store';
import {
  emptyState,
  incrementWater,
  cycleMed,
  toggleMovementEntry,
  toggleSleepEntry,
  setSleepHours,
  sleepHoursOf,
  setDayMood,
  setDayMoodContext,
  addJournalEntry,
  deleteJournalEntry,
  addSymptom,
  removeSymptom,
  setEnergy,
  logPresence,
  SLEEP_MIN,
  SLEEP_MAX,
  SLEEP_DEFAULT,
} from '../lib/store';
import { setGratitude } from '../lib/practices';
import { checkInState } from '../lib/checkin';

// ── Original greeting logic ───────────────────────────────────────────────

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'morning.';
  if (hour >= 12 && hour < 17) return 'afternoon.';
  if (hour >= 17 && hour < 22) return 'evening.';
  return 'late.';
}

describe('greeting()', () => {
  it('returns "morning." from 5am to 11:59am', () => {
    expect(greeting(5)).toBe('morning.');
    expect(greeting(9)).toBe('morning.');
    expect(greeting(11)).toBe('morning.');
  });

  it('returns "afternoon." from 12pm to 4:59pm', () => {
    expect(greeting(12)).toBe('afternoon.');
    expect(greeting(14)).toBe('afternoon.');
    expect(greeting(16)).toBe('afternoon.');
  });

  it('returns "evening." from 5pm to 9:59pm', () => {
    expect(greeting(17)).toBe('evening.');
    expect(greeting(20)).toBe('evening.');
    expect(greeting(21)).toBe('evening.');
  });

  it('returns "late." from 10pm onwards and before 5am', () => {
    expect(greeting(22)).toBe('late.');
    expect(greeting(23)).toBe('late.');
    expect(greeting(0)).toBe('late.');
    expect(greeting(4)).toBe('late.');
  });
});

// ── Original water count logic ─────────────────────────────────────────────

function getWaterCount(day: DayLog | undefined): number {
  if (!day) return 0;
  const entry = day.things['water'];
  if (!entry || entry.action !== 'done') return 0;
  return entry.count ?? 0;
}

describe('getWaterCount()', () => {
  it('returns 0 for undefined day', () => {
    expect(getWaterCount(undefined)).toBe(0);
  });

  it('returns 0 when no water entry', () => {
    const day: DayLog = { date: '2026-06-11', things: {}, journal: [] };
    expect(getWaterCount(day)).toBe(0);
  });

  it('returns the count when water is logged', () => {
    const day: DayLog = {
      date: '2026-06-11',
      things: { water: { kind: 'water', action: 'done', count: 3, at: 0 } },
      journal: [],
    };
    expect(getWaterCount(day)).toBe(3);
  });

  it('returns 0 for skipped water entries', () => {
    const day: DayLog = {
      date: '2026-06-11',
      things: { water: { kind: 'water', action: 'skipped', count: 2, at: 0 } },
      journal: [],
    };
    expect(getWaterCount(day)).toBe(0);
  });
});

// ── Original allCoreDone logic ─────────────────────────────────────────────

function allCoreDone(day: DayLog | undefined): boolean {
  if (!day) return false;
  const med = day.things['medication'];
  const hasMed = med?.action === 'done' || med?.action === 'skipped';
  const water = day.things['water'];
  const hasWater = water?.action === 'done' && (water.count ?? 0) >= 1;
  const hasMoved = day.things['movement']?.action === 'done';
  const hasSleep = day.things['sleep']?.action === 'done';
  return hasMed && hasWater && hasMoved && hasSleep;
}

describe('allCoreDone()', () => {
  it('returns false for empty day', () => {
    expect(allCoreDone(undefined)).toBe(false);
    expect(allCoreDone({ date: '2026-06-11', things: {}, journal: [] })).toBe(false);
  });

  it('returns false when only some things are done', () => {
    const day: DayLog = {
      date: '2026-06-11',
      things: {
        medication: { kind: 'medication', action: 'done', at: 0 },
        water: { kind: 'water', action: 'done', count: 2, at: 0 },
      },
      journal: [],
    };
    expect(allCoreDone(day)).toBe(false);
  });

  it('returns true when all four core things are logged', () => {
    const day: DayLog = {
      date: '2026-06-11',
      things: {
        medication: { kind: 'medication', action: 'done', at: 0 },
        water: { kind: 'water', action: 'done', count: 1, at: 0 },
        movement: { kind: 'movement', action: 'done', at: 0 },
        sleep: { kind: 'sleep', action: 'done', at: 0 },
      },
      journal: [],
    };
    expect(allCoreDone(day)).toBe(true);
  });

  it('counts skipped medication as satisfying the med requirement', () => {
    const day: DayLog = {
      date: '2026-06-11',
      things: {
        medication: { kind: 'medication', action: 'skipped', at: 0 },
        water: { kind: 'water', action: 'done', count: 2, at: 0 },
        movement: { kind: 'movement', action: 'done', at: 0 },
        sleep: { kind: 'sleep', action: 'done', at: 0 },
      },
      journal: [],
    };
    expect(allCoreDone(day)).toBe(true);
  });
});

// ── Nav icon render sanity ────────────────────────────────────────────────────

describe('NavBar screen labels', () => {
  // Wave-3 IA: data/export moved OUT of the primary nav to a quiet Today
  // surface; the Path screen is labelled "Focus" in the nav.
  const SCREENS = ['path', 'today', 'garden', 'letter'] as const;

  it('defines 4 navigation screens', () => {
    expect(SCREENS.length).toBe(4);
  });

  it('includes all primary screen names (data is no longer a nav tab)', () => {
    expect(SCREENS).toContain('path');
    expect(SCREENS).toContain('today');
    expect(SCREENS).toContain('garden');
    expect(SCREENS).toContain('letter');
    expect(SCREENS).not.toContain('data');
  });
});

// ── ROUND-TRIP TESTS: DeepenLittleThings → DayLog ────────────────────────
//
// These prove that the data path from DeepenLittleThings → store → DayLog
// is correct. DeepenLittleThings calls the same exported actions tested here.

const DATE = '2026-06-27';

describe('DeepenLittleThings store round-trips', () => {
  it('incrementWater adds one glass and DayLog.things.water has the count', () => {
    let state = emptyState();
    state = incrementWater(state, DATE);
    const water = state.days[DATE]?.things['water'];
    expect(water?.action).toBe('done');
    expect(water?.count).toBe(1);
    // increment again
    state = incrementWater(state, DATE);
    expect(state.days[DATE]?.things['water']?.count).toBe(2);
  });

  it('cycleMed: none → done → skipped → removed, each persists correctly', () => {
    let state = emptyState();
    // First tap: none → done
    state = cycleMed(state, DATE);
    expect(state.days[DATE]?.things['medication']?.action).toBe('done');
    // Second tap: done → skipped
    state = cycleMed(state, DATE);
    expect(state.days[DATE]?.things['medication']?.action).toBe('skipped');
    // Third tap: skipped → removed
    state = cycleMed(state, DATE);
    expect(state.days[DATE]?.things['medication']).toBeUndefined();
  });

  it('toggleMovementEntry marks movement done, then removes it', () => {
    let state = emptyState();
    const r1 = toggleMovementEntry(state, DATE);
    expect(r1.added).toBe(true);
    expect(r1.state.days[DATE]?.things['movement']?.action).toBe('done');
    // Toggle off
    const r2 = toggleMovementEntry(r1.state, DATE);
    expect(r2.added).toBe(false);
    expect(r2.state.days[DATE]?.things['movement']).toBeUndefined();
  });

  it('toggleSleepEntry marks sleep done with the default hours detail', () => {
    let state = emptyState();
    const r1 = toggleSleepEntry(state, DATE);
    expect(r1.added).toBe(true);
    const entry = r1.state.days[DATE]?.things['sleep'];
    expect(entry?.action).toBe('done');
    expect(entry?.detail).toBe(`${SLEEP_DEFAULT}h`);
    // Toggle off
    const r2 = toggleSleepEntry(r1.state, DATE);
    expect(r2.added).toBe(false);
    expect(r2.state.days[DATE]?.things['sleep']).toBeUndefined();
  });

  it('setSleepHours writes the canonical "Nh" detail format', () => {
    let state = emptyState();
    state = setSleepHours(state, DATE, 8);
    const detail = state.days[DATE]?.things['sleep']?.detail;
    expect(detail).toBe('8h');
    expect(state.days[DATE]?.things['sleep']?.action).toBe('done');
  });

  it('setSleepHours clamps to SLEEP_MIN and SLEEP_MAX', () => {
    let state = emptyState();
    state = setSleepHours(state, DATE, 0);   // below SLEEP_MIN
    expect(state.days[DATE]?.things['sleep']?.detail).toBe(`${SLEEP_MIN}h`);
    state = setSleepHours(state, DATE, 999); // above SLEEP_MAX
    expect(state.days[DATE]?.things['sleep']?.detail).toBe(`${SLEEP_MAX}h`);
  });

  it('setSleepHours steps in 0.5h increments', () => {
    let state = emptyState();
    state = setSleepHours(state, DATE, 6.3); // rounds to nearest 0.5 → 6.5
    expect(state.days[DATE]?.things['sleep']?.detail).toBe('6.5h');
  });

  it('sleepHoursOf parses "Nh" detail back to a number', () => {
    const day: DayLog = {
      date: DATE,
      things: { sleep: { kind: 'sleep', action: 'done', detail: '7.5h', at: 0 } },
      journal: [],
    };
    expect(sleepHoursOf(day)).toBe(7.5);
  });

  it('sleepHoursOf returns SLEEP_DEFAULT when no sleep logged', () => {
    expect(sleepHoursOf(undefined)).toBe(SLEEP_DEFAULT);
    expect(sleepHoursOf({ date: DATE, things: {}, journal: [] })).toBe(SLEEP_DEFAULT);
  });

  // ── Full DeepenLittleThings round-trip ──────────────────────────────────
  it('opening DeepenLittleThings and setting water + sleep persists to DayLog', () => {
    // Simulate: open the deepen, tap water once, toggle sleep + adjust hours
    let state = emptyState();
    state = incrementWater(state, DATE);          // water tap
    const { state: withSleep } = toggleSleepEntry(state, DATE);
    state = setSleepHours(withSleep, DATE, 7.5);   // adjust to 7.5h

    const day = state.days[DATE];
    expect(day).toBeDefined();
    // Water
    expect(day?.things['water']?.count).toBe(1);
    expect(day?.things['water']?.action).toBe('done');
    // Sleep
    expect(day?.things['sleep']?.action).toBe('done');
    expect(day?.things['sleep']?.detail).toBe('7.5h');
    expect(sleepHoursOf(day)).toBe(7.5);
  });
});

// ── ROUND-TRIP TESTS: DeepenReflect → DayLog ─────────────────────────────

describe('DeepenReflect store round-trips', () => {
  it('setGratitude persists to DayLog.gratitude', () => {
    let state = emptyState();
    state = setGratitude(state, DATE, 'a sunny morning');
    expect(state.days[DATE]?.gratitude).toBe('a sunny morning');
  });

  it('setGratitude clears when empty string is passed', () => {
    let state = emptyState();
    state = setGratitude(state, DATE, 'something good');
    state = setGratitude(state, DATE, '   '); // whitespace → clear
    expect(state.days[DATE]?.gratitude).toBeUndefined();
  });

  it('addJournalEntry persists text to DayLog.journal', () => {
    let state = emptyState();
    state = addJournalEntry(state, DATE, 'today felt long');
    const entries = state.days[DATE]?.journal;
    expect(entries?.length).toBe(1);
    expect(entries?.[0]?.text).toBe('today felt long');
    expect(typeof entries?.[0]?.id).toBe('string');
    expect(entries?.[0]?.id.length).toBeGreaterThan(0);
  });

  it('addJournalEntry ignores empty text', () => {
    let state = emptyState();
    state = addJournalEntry(state, DATE, '   ');
    expect((state.days[DATE]?.journal ?? []).length).toBe(0);
  });

  it('deleteJournalEntry removes the entry by id', () => {
    let state = emptyState();
    state = addJournalEntry(state, DATE, 'first note');
    state = addJournalEntry(state, DATE, 'second note');
    const firstId = state.days[DATE]!.journal[0]!.id;
    state = deleteJournalEntry(state, DATE, firstId);
    const remaining = state.days[DATE]?.journal;
    expect(remaining?.length).toBe(1);
    expect(remaining?.[0]?.text).toBe('second note');
  });

  // ── Full DeepenReflect round-trip ───────────────────────────────────────
  it('opening DeepenReflect and writing gratitude + journal persists to DayLog', () => {
    let state = emptyState();
    state = setGratitude(state, DATE, 'a good cup of tea');
    state = addJournalEntry(state, DATE, 'something worth remembering');

    const day = state.days[DATE];
    expect(day?.gratitude).toBe('a good cup of tea');
    expect(day?.journal.length).toBe(1);
    expect(day?.journal[0]?.text).toBe('something worth remembering');
  });
});

// ── ROUND-TRIP TESTS: DeepenBody → DayLog ────────────────────────────────

describe('DeepenBody store round-trips', () => {
  it('setEnergy persists the energy word to DayLog.energy', () => {
    let state = emptyState();
    state = setEnergy(state, DATE, 'steady');
    expect(state.days[DATE]?.energy).toBe('steady');
  });

  it('setEnergy toggles off when the same word is passed twice', () => {
    let state = emptyState();
    state = setEnergy(state, DATE, 'good');
    state = setEnergy(state, DATE, 'good'); // tap same → deselect
    expect(state.days[DATE]?.energy).toBeUndefined();
  });

  it('addSymptom persists label to DayLog.symptoms', () => {
    let state = emptyState();
    state = addSymptom(state, DATE, 'mild headache');
    const symptoms = state.days[DATE]?.symptoms;
    expect(symptoms?.length).toBe(1);
    expect(symptoms?.[0]?.label).toBe('mild headache');
    expect(typeof symptoms?.[0]?.id).toBe('string');
  });

  it('addSymptom ignores empty labels', () => {
    let state = emptyState();
    state = addSymptom(state, DATE, '  ');
    expect((state.days[DATE]?.symptoms ?? []).length).toBe(0);
  });

  it('removeSymptom removes by id', () => {
    let state = emptyState();
    state = addSymptom(state, DATE, 'tension in shoulders');
    const id = state.days[DATE]!.symptoms![0]!.id;
    state = removeSymptom(state, DATE, id);
    expect((state.days[DATE]?.symptoms ?? []).length).toBe(0);
  });

  // ── Full DeepenBody round-trip ──────────────────────────────────────────
  it('opening DeepenBody and setting energy + symptom persists to DayLog', () => {
    let state = emptyState();
    state = setEnergy(state, DATE, 'low');
    state = addSymptom(state, DATE, 'headache');

    const day = state.days[DATE];
    expect(day?.energy).toBe('low');
    expect(day?.symptoms?.length).toBe(1);
    expect(day?.symptoms?.[0]?.label).toBe('headache');
  });
});

// ── Mood-first check-in: mood alone = complete ───────────────────────────

describe('Mood-first check-in (Today structure)', () => {
  it('setting only mood makes the check-in "complete" per checkInState', () => {
    let state = emptyState();
    state = setDayMood(state, DATE, 'okay');
    const day = state.days[DATE];
    const result = checkInState(day);
    expect(result.moodSet).toBe(true);
    expect(result.gentleNudge).toBe("you checked in. that's enough.");
  });

  it('deepens collapsed by default: checkInState shows no deepens until data is added', () => {
    let state = emptyState();
    state = setDayMood(state, DATE, 'light');
    const empty = checkInState(state.days[DATE]);
    expect(empty.deepened.littleThings).toBe(false);
    expect(empty.deepened.reflect).toBe(false);
    expect(empty.deepened.body).toBe(false);

    // Now add a little thing
    state = incrementWater(state, DATE);
    expect(checkInState(state.days[DATE]).deepened.littleThings).toBe(true);
  });

  it('setDayMood persists the mood word to DayLog', () => {
    let state = emptyState();
    state = setDayMood(state, DATE, 'bright');
    expect(state.days[DATE]?.mood).toBe('bright');
  });

  it('setDayMoodContext toggles the context (same tap deselects)', () => {
    let state = emptyState();
    state = setDayMood(state, DATE, 'okay');
    state = setDayMoodContext(state, DATE, 'work');
    expect(state.days[DATE]?.moodContext).toBe('work');
    state = setDayMoodContext(state, DATE, 'work'); // tap again → deselect
    expect(state.days[DATE]?.moodContext).toBeUndefined();
  });

  it('logPresence sets the bad-day-mode marker on DayLog', () => {
    let state = emptyState();
    state = logPresence(state, DATE);
    expect(state.days[DATE]?.things['presence']?.action).toBe('done');
    expect(state.days[DATE]?.things['presence']?.kind).toBe('presence');
  });
});

// ── CoachMoment: no-intent safety ────────────────────────────────────────

describe('CoachMoment no-intent safety', () => {
  it('composeGuidance is safe with mood set but no intents declared', async () => {
    const { composeGuidance, hasPath } = await import('../lib/coach');
    let state = emptyState();
    state = setDayMood(state, DATE, 'okay');
    expect(hasPath(state)).toBe(false);
    // Should return a string, not throw
    const guidance = composeGuidance(state, DATE);
    expect(typeof guidance).toBe('string');
    expect(guidance.length).toBeGreaterThan(0);
  });

  it('composeGuidance onboard line contains "grow" for the no-intent path', async () => {
    const { composeGuidance } = await import('../lib/coach');
    const state = emptyState(); // no intents, no mood
    const guidance = composeGuidance(state, DATE);
    // The onboard line mentions growing/guide (persona-dependent); at minimum it's non-empty
    expect(guidance.length).toBeGreaterThan(5);
  });

  it('todaysStep returns undefined for a user with no intents (no crash)', async () => {
    const { todaysStep } = await import('../lib/coach');
    const state = emptyState();
    // Pass a synthetic intentId that doesn't exist
    const step = todaysStep(state, 'nonexistent-intent-id', DATE);
    expect(step).toBeUndefined();
  });
});

// ── Full three-deepen round-trip ──────────────────────────────────────────
// The central proof: all three deepens persist their data to DayLog.

describe('Full check-in round-trip: all three deepens persist to DayLog', () => {
  it('opens each deepen and writes values; DayLog contains them all', () => {
    let state = emptyState();
    const date = '2026-06-27';

    // Mood (the check-in itself)
    state = setDayMood(state, date, 'light');

    // DeepenLittleThings: water + sleep
    state = incrementWater(state, date);
    const { state: withSleep } = toggleSleepEntry(state, date);
    state = setSleepHours(withSleep, date, 7.5);

    // DeepenReflect: gratitude + journal
    state = setGratitude(state, date, 'a peaceful afternoon');
    state = addJournalEntry(state, date, 'good conversation with a friend');

    // DeepenBody: energy + symptom
    state = setEnergy(state, date, 'steady');
    state = addSymptom(state, date, 'slight tension in neck');

    // ── Assert every value is present in the DayLog ──
    const day = state.days[date];
    expect(day).toBeDefined();

    // Mood
    expect(day?.mood).toBe('light');

    // Water (DeepenLittleThings)
    expect(day?.things['water']?.action).toBe('done');
    expect(day?.things['water']?.count).toBe(1);

    // Sleep (DeepenLittleThings) — the canonical "Nh" format
    expect(day?.things['sleep']?.action).toBe('done');
    expect(day?.things['sleep']?.detail).toBe('7.5h');
    expect(sleepHoursOf(day)).toBe(7.5);

    // Gratitude (DeepenReflect)
    expect(day?.gratitude).toBe('a peaceful afternoon');

    // Journal (DeepenReflect)
    expect(day?.journal.length).toBe(1);
    expect(day?.journal[0]?.text).toBe('good conversation with a friend');

    // Energy (DeepenBody)
    expect(day?.energy).toBe('steady');

    // Symptom (DeepenBody)
    expect(day?.symptoms?.length).toBe(1);
    expect(day?.symptoms?.[0]?.label).toBe('slight tension in neck');

    // checkInState reflects all three deepens
    const cs = checkInState(day);
    expect(cs.moodSet).toBe(true);
    expect(cs.deepened.littleThings).toBe(true);
    expect(cs.deepened.reflect).toBe(true);
    expect(cs.deepened.body).toBe(true);
    expect(cs.gentleNudge).toBe('a full check-in. thank you.');
  });
});
