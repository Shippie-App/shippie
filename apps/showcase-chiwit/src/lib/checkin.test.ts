import { describe, it, expect } from 'bun:test';
import { checkInState } from './checkin';
import type { DayLog } from './store';

describe('checkInState()', () => {
  it('returns an inviting nudge when nothing is logged', () => {
    const result = checkInState(undefined);
    expect(result.moodSet).toBe(false);
    expect(result.deepened.littleThings).toBe(false);
    expect(result.deepened.reflect).toBe(false);
    expect(result.deepened.body).toBe(false);
    expect(result.gentleNudge).toBe('how are you today?');
  });

  it('returns an affirming nudge when mood is the only thing set', () => {
    const day: DayLog = { date: '2026-06-27', mood: 'okay', things: {}, journal: [] };
    const result = checkInState(day);
    expect(result.moodSet).toBe(true);
    expect(result.deepened.littleThings).toBe(false);
    expect(result.deepened.reflect).toBe(false);
    expect(result.deepened.body).toBe(false);
    expect(result.gentleNudge).toBe("you checked in. that's enough.");
  });

  it('mood alone counts as a complete check-in (no deepens required)', () => {
    const day: DayLog = { date: '2026-06-27', mood: 'heavy', things: {}, journal: [] };
    const result = checkInState(day);
    expect(result.moodSet).toBe(true);
    // A mood-only check-in is complete — the nudge is affirming, not prompting
    expect(result.gentleNudge).not.toBe('how are you today?');
  });

  it('detects littleThings when water is logged', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'light',
      things: { water: { kind: 'water', action: 'done', count: 2, at: 0 } },
      journal: [],
    };
    const result = checkInState(day);
    expect(result.deepened.littleThings).toBe(true);
    expect(result.gentleNudge).toBe('a little more, noted.');
  });

  it('detects littleThings when medication is logged (done or skipped)', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: { medication: { kind: 'medication', action: 'skipped', at: 0 } },
      journal: [],
    };
    expect(checkInState(day).deepened.littleThings).toBe(true);
  });

  it('detects littleThings when movement is logged', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: { movement: { kind: 'movement', action: 'done', at: 0 } },
      journal: [],
    };
    expect(checkInState(day).deepened.littleThings).toBe(true);
  });

  it('detects littleThings when sleep is logged', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: { sleep: { kind: 'sleep', action: 'done', detail: '7h', at: 0 } },
      journal: [],
    };
    expect(checkInState(day).deepened.littleThings).toBe(true);
  });

  it('does NOT detect littleThings for skipped water (count=0 not interesting)', () => {
    const day: DayLog = {
      date: '2026-06-27',
      things: { water: { kind: 'water', action: 'skipped', count: 0, at: 0 } },
      journal: [],
    };
    expect(checkInState(day).deepened.littleThings).toBe(false);
  });

  it('detects reflect when gratitude is set', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: {},
      journal: [],
      gratitude: 'a sunny morning',
    };
    const result = checkInState(day);
    expect(result.deepened.reflect).toBe(true);
    expect(result.gentleNudge).toBe('a little more, noted.');
  });

  it('detects reflect when journal has an entry', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: {},
      journal: [{ id: '1', text: 'some words', at: 0 }],
    };
    expect(checkInState(day).deepened.reflect).toBe(true);
  });

  it('detects reflect when a practice is logged', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: {},
      journal: [],
      practices: { breathe: { id: 'breathe', at: 0 } },
    };
    expect(checkInState(day).deepened.reflect).toBe(true);
  });

  it('detects body when energy is set', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: {},
      journal: [],
      energy: 'steady',
    };
    const result = checkInState(day);
    expect(result.deepened.body).toBe(true);
  });

  it('detects body when symptoms are present', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'okay',
      things: {},
      journal: [],
      symptoms: [{ id: 'a', label: 'headache', at: 0 }],
    };
    expect(checkInState(day).deepened.body).toBe(true);
  });

  it('returns the "good care" nudge when two deepens are present', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'light',
      things: { water: { kind: 'water', action: 'done', count: 1, at: 0 } },
      journal: [],
      gratitude: 'something good',
    };
    const result = checkInState(day);
    expect(result.deepened.littleThings).toBe(true);
    expect(result.deepened.reflect).toBe(true);
    expect(result.gentleNudge).toBe("you're taking good care.");
  });

  it('returns the full-check-in nudge when all three deepens are done', () => {
    const day: DayLog = {
      date: '2026-06-27',
      mood: 'light',
      things: { water: { kind: 'water', action: 'done', count: 1, at: 0 } },
      journal: [],
      gratitude: 'something good',
      energy: 'good',
    };
    const result = checkInState(day);
    expect(result.deepened.littleThings).toBe(true);
    expect(result.deepened.reflect).toBe(true);
    expect(result.deepened.body).toBe(true);
    expect(result.gentleNudge).toBe('a full check-in. thank you.');
  });

  it('shows the inviting nudge even if little-things are set but no mood', () => {
    const day: DayLog = {
      date: '2026-06-27',
      things: { medication: { kind: 'medication', action: 'done', at: 0 } },
      journal: [],
    };
    const result = checkInState(day);
    expect(result.moodSet).toBe(false);
    expect(result.deepened.littleThings).toBe(true);
    // No mood = the top-level question takes priority
    expect(result.gentleNudge).toBe('how are you today?');
  });

  it('never uses obligation language in any nudge', () => {
    const days: (DayLog | undefined)[] = [
      undefined,
      { date: '2026-06-27', mood: 'okay', things: {}, journal: [] },
      { date: '2026-06-27', mood: 'heavy', things: {}, journal: [], energy: 'drained' },
    ];
    const obligationWords = ['must', 'should', 'need', 'have to', 'required', 'fail', 'basics', 'checklist'];
    for (const day of days) {
      const nudge = checkInState(day).gentleNudge.toLowerCase();
      for (const word of obligationWords) {
        expect(nudge).not.toContain(word);
      }
    }
  });
});
