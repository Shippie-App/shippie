import { describe, test, expect, beforeEach } from 'bun:test';

// In-memory localStorage mock (summary pulls in store which touches localStorage indirectly)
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

import { clinicianSummaryText } from './summary';
import { emptyState } from './store';
import type { ChiwitState, DayLog } from './store';

function makeDay(date: string, opts: Partial<DayLog> = {}): DayLog {
  return { date, things: {}, journal: [], ...opts };
}

// Anchor "today" to a Thursday so getWeekBounds → completed week Sun May 31..Sat Jun 6 2026
const TODAY = new Date(2026, 5, 11); // Thu Jun 11 2026

function stateWithWeek(): ChiwitState {
  const s = emptyState();
  s.days = {
    '2026-06-01': makeDay('2026-06-01', {
      mood: 'heavy',
      things: {
        medication: { kind: 'medication', action: 'done', at: 1 },
        sleep: { kind: 'sleep', action: 'done', detail: '6h', at: 2 },
        water: { kind: 'water', action: 'done', count: 4, at: 3 },
      },
    }),
    '2026-06-02': makeDay('2026-06-02', {
      mood: 'okay',
      things: {
        medication: { kind: 'medication', action: 'skipped', at: 1 },
        movement: { kind: 'movement', action: 'done', at: 2 },
        sleep: { kind: 'sleep', action: 'done', detail: '8h', at: 3 },
      },
    }),
    '2026-06-04': makeDay('2026-06-04', {
      mood: 'okay',
      things: { water: { kind: 'water', action: 'done', count: 2, at: 1 } },
    }),
  };
  return s;
}

describe('clinicianSummaryText', () => {
  beforeEach(() => localStorage.clear());

  test('includes the week range and days-logged count', () => {
    const text = clinicianSummaryText(stateWithWeek(), TODAY);
    expect(text).toContain('Week: 2026-05-31 to 2026-06-06');
    expect(text).toContain('Days logged: 3 of 7');
  });

  test('reports mood distribution counts per word', () => {
    const text = clinicianSummaryText(stateWithWeek(), TODAY);
    expect(text).toContain('heavy: 1');
    expect(text).toContain('okay: 2');
    expect(text).toContain('bright: 0');
  });

  test('reports avg sleep, med adherence, movement and hydration', () => {
    const text = clinicianSummaryText(stateWithWeek(), TODAY);
    expect(text).toContain('SLEEP: avg 7.0h'); // (6 + 8) / 2
    expect(text).toContain('MEDICATION: taken 1 of 7 days');
    expect(text).toContain('MOVEMENT: 1 of 7 days');
    expect(text).toContain('HYDRATION: avg 3.0 glasses'); // (4 + 2) / 2
  });

  test('handles a totally empty week without fabricating stats', () => {
    const text = clinicianSummaryText(emptyState(), TODAY);
    expect(text).toContain('Days logged: 0 of 7');
    expect(text).toContain('no moods logged this week');
    expect(text).toContain('SLEEP: not logged this week');
    expect(text).toContain('ENERGY: not logged this week');
    expect(text).toContain('SYMPTOMS');
    expect(text).toContain('none noted this week');
    expect(text).toContain('OBSERVATIONS');
    expect(text).toContain('none active');
  });

  test('reports energy words and symptom notes when present', () => {
    const s = stateWithWeek();
    s.days['2026-06-01'] = { ...s.days['2026-06-01']!, energy: 'steady', symptoms: [{ id: 'x', label: 'headache', at: 1 }] };
    s.days['2026-06-02'] = { ...s.days['2026-06-02']!, energy: 'steady' };
    const text = clinicianSummaryText(s, TODAY);
    expect(text).toContain('ENERGY: steady 2');
    expect(text).toContain('SYMPTOMS');
    expect(text).toContain('2026-06-01: headache');
  });
});
