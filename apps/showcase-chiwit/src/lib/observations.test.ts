import { describe, test, expect, beforeEach } from 'bun:test';

// In-memory localStorage mock
class MemoryStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
  key(index: number) { return Array.from(this.map.keys())[index] ?? null; }
}

(globalThis as unknown as Record<string, unknown>).localStorage = new MemoryStorage();

import { computeObservations, medAdherence, weekRhythms, MIN_EVIDENCE, type Observation } from './observations';
import type { DayLog, AmbientEvent } from './store';

describe('weekRhythms practiceDays', () => {
  test('counts days with at least one practice logged', () => {
    const today = new Date('2026-06-25T12:00:00');
    const days: Record<string, DayLog> = {
      '2026-06-24': { date: '2026-06-24', things: {}, journal: [], practices: { meditate: { id: 'meditate', at: 1 } } },
      '2026-06-25': { date: '2026-06-25', things: {}, journal: [], practices: { breathe: { id: 'breathe', at: 1 }, ground: { id: 'ground', at: 2 } } },
      '2026-06-23': { date: '2026-06-23', things: {}, journal: [] },
    };
    expect(weekRhythms(days, 7, today).practiceDays).toBe(2);
  });
});

// Build a day with movement + mood
function makeMovementDay(date: string, mood: DayLog['mood']): DayLog {
  return {
    date,
    mood,
    things: {
      movement: { kind: 'movement', action: 'done', at: 1 },
    },
    journal: [],
  };
}

function makeStationaryDay(date: string, mood: DayLog['mood']): DayLog {
  return { date, mood, things: {}, journal: [] };
}

function makeHeavyJournaledDay(date: string): DayLog {
  return {
    date,
    mood: 'heavy',
    things: {},
    journal: [{ id: 'j1', text: 'wrote something', at: 1 }],
  };
}

describe('observations', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('returns empty when below MIN_EVIDENCE threshold', () => {
    // Only 3 days — below 7
    const days: Record<string, DayLog> = {
      '2026-06-01': makeMovementDay('2026-06-01', 'light'),
      '2026-06-02': makeStationaryDay('2026-06-02', 'low'),
      '2026-06-03': makeMovementDay('2026-06-03', 'okay'),
    };
    const result = computeObservations(days, [], []);
    expect(result).toHaveLength(0);
  });

  test('dismissed observations are excluded', () => {
    // Build enough data to trigger movement-mood observation
    const days: Record<string, DayLog> = {};
    for (let i = 1; i <= 8; i++) {
      const date = `2026-06-${String(i).padStart(2, '0')}`;
      days[date] = i % 2 === 0
        ? makeMovementDay(date, 'light')
        : makeStationaryDay(date, 'low');
    }
    // Add 3 more so we have enough moved+mood AND stationary+mood
    days['2026-06-09'] = makeMovementDay('2026-06-09', 'bright');
    days['2026-06-10'] = makeMovementDay('2026-06-10', 'light');

    const dismissed = ['obs:movement-mood', 'obs:journal-heavy', 'obs:coffee-sleep'];
    const result = computeObservations(days, [], dismissed);
    expect(result.every((o) => !dismissed.includes(o.id))).toBe(true);
  });

  test('microcopy suffix invariant — each observation ends with approved phrase', () => {
    const VALID_SUFFIXES = ['just something noticed', 'worth knowing, nothing more'];

    // Build enough heavy+journaled days to trigger journal-heavy
    const days: Record<string, DayLog> = {};
    for (let i = 1; i <= 8; i++) {
      const date = `2026-06-${String(i).padStart(2, '0')}`;
      days[date] = makeHeavyJournaledDay(date);
    }
    // Also add enough movement days to potentially trigger movement-mood
    for (let i = 9; i <= 14; i++) {
      const date = `2026-06-${String(i).padStart(2, '0')}`;
      days[date] = i % 2 === 0
        ? makeMovementDay(date, 'light')
        : makeStationaryDay(date, 'low');
    }
    days['2026-06-15'] = makeMovementDay('2026-06-15', 'bright');
    days['2026-06-16'] = makeMovementDay('2026-06-16', 'light');
    days['2026-06-17'] = makeMovementDay('2026-06-17', 'bright');

    const results = computeObservations(days, [], []);
    for (const obs of results) {
      const endsCorrectly = VALID_SUFFIXES.some((suffix) =>
        obs.microcopy.endsWith(suffix),
      );
      expect(endsCorrectly).toBe(true);
    }
  });

  test('MIN_EVIDENCE is 7', () => {
    expect(MIN_EVIDENCE).toBe(7);
  });

  test('no observations for empty days', () => {
    expect(computeObservations({}, [], [])).toHaveLength(0);
  });
});

// ── Medication adherence + medication-mood rule ────────────────────────────────

function makeMedDay(date: string, action: 'done' | 'skipped', mood: DayLog['mood']): DayLog {
  return {
    date,
    mood,
    things: { medication: { kind: 'medication', action, at: 1 } },
    journal: [],
  };
}

describe('medAdherence', () => {
  test('counts done-meds days in the trailing window', () => {
    const anchor = new Date(2026, 5, 10); // Jun 10 2026
    const days: Record<string, DayLog> = {
      '2026-06-04': makeMedDay('2026-06-04', 'done', 'okay'),
      '2026-06-05': makeMedDay('2026-06-05', 'skipped', 'low'),
      '2026-06-06': makeMedDay('2026-06-06', 'done', 'light'),
      '2026-06-10': makeMedDay('2026-06-10', 'done', 'okay'),
    };
    const r = medAdherence(days, 7, anchor);
    expect(r.window).toBe(7);
    // window is Jun 4..Jun 10; done days = 04, 06, 10 → 3
    expect(r.taken).toBe(3);
  });

  test('returns zero taken when no medication logged', () => {
    const r = medAdherence({}, 7, new Date(2026, 5, 10));
    expect(r.taken).toBe(0);
    expect(r.window).toBe(7);
  });
});

// ── Holistic rest–mood rule ─────────────────────────────────────────────────

function makeSleepDay(date: string, hours: number, mood: DayLog['mood']): DayLog {
  return {
    date,
    mood,
    things: { sleep: { kind: 'sleep', action: 'done', detail: `${hours}h`, at: 1 } },
    journal: [],
  };
}

describe('rest-mood observation rule', () => {
  test('surfaces when fuller-rest nights skew lighter in mood, with valid microcopy', () => {
    const days: Record<string, DayLog> = {
      // 4 fuller nights (>=7h), lighter moods
      '2026-06-01': makeSleepDay('2026-06-01', 8, 'light'),
      '2026-06-02': makeSleepDay('2026-06-02', 7.5, 'bright'),
      '2026-06-03': makeSleepDay('2026-06-03', 7, 'okay'),
      '2026-06-04': makeSleepDay('2026-06-04', 8, 'light'),
      // 3 shorter nights (<7h), heavier moods
      '2026-06-05': makeSleepDay('2026-06-05', 5, 'heavy'),
      '2026-06-06': makeSleepDay('2026-06-06', 6, 'low'),
      '2026-06-07': makeSleepDay('2026-06-07', 5.5, 'heavy'),
    };
    const results = computeObservations(days, [], []);
    const rest = results.find((o) => o.id === 'obs:rest-mood');
    expect(rest).toBeDefined();
    expect(rest?.microcopy).toBe('just something noticed');
  });

  test('does not surface when fuller nights are not lighter', () => {
    const days: Record<string, DayLog> = {
      '2026-06-01': makeSleepDay('2026-06-01', 8, 'heavy'),
      '2026-06-02': makeSleepDay('2026-06-02', 7.5, 'low'),
      '2026-06-03': makeSleepDay('2026-06-03', 7, 'heavy'),
      '2026-06-05': makeSleepDay('2026-06-05', 5, 'bright'),
      '2026-06-06': makeSleepDay('2026-06-06', 6, 'light'),
      '2026-06-07': makeSleepDay('2026-06-07', 5.5, 'bright'),
      '2026-06-08': makeSleepDay('2026-06-08', 5, 'light'),
    };
    const results = computeObservations(days, [], []);
    expect(results.find((o) => o.id === 'obs:rest-mood')).toBeUndefined();
  });

  test('respects dismissal', () => {
    const days: Record<string, DayLog> = {
      '2026-06-01': makeSleepDay('2026-06-01', 8, 'light'),
      '2026-06-02': makeSleepDay('2026-06-02', 7.5, 'bright'),
      '2026-06-03': makeSleepDay('2026-06-03', 7, 'okay'),
      '2026-06-04': makeSleepDay('2026-06-04', 8, 'light'),
      '2026-06-05': makeSleepDay('2026-06-05', 5, 'heavy'),
      '2026-06-06': makeSleepDay('2026-06-06', 6, 'low'),
      '2026-06-07': makeSleepDay('2026-06-07', 5.5, 'heavy'),
    };
    const results = computeObservations(days, [], ['obs:rest-mood']);
    expect(results.find((o) => o.id === 'obs:rest-mood')).toBeUndefined();
  });
});
