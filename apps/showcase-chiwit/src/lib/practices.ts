// Spirit-lane practices — meditation, breathwork, grounding, gratitude by
// default; users can add their own (prayer, ritual, etc.). No faith
// assumption is baked into the shipped set.
import type { ChiwitState, DayLog, MomentKind } from './store';

export type PracticeLane = 'spirit';
export type PracticeKind =
  | 'meditation'
  | 'breathwork'
  | 'grounding'
  | 'gratitude'
  | 'prayer'
  | 'scripture'
  | 'ritual'
  | 'custom';

export interface Practice {
  id: string;
  lane: PracticeLane;
  label: string;
  kind: PracticeKind;
}

export interface PracticeEntry {
  id: string;
  at: number;
}

// Gratitude is NOT a chip here — it has its own dedicated one-liner on Today,
// which is the better low-friction surface. These three are the tappable
// spirit practices; users can add their own (prayer, ritual, etc.).
export const DEFAULT_PRACTICES: Practice[] = [
  { id: 'meditate', lane: 'spirit', label: 'a minute of stillness', kind: 'meditation' },
  { id: 'breathe', lane: 'spirit', label: 'one easy breath', kind: 'breathwork' },
  { id: 'ground', lane: 'spirit', label: 'feet on the ground', kind: 'grounding' },
];

export function allPractices(state: ChiwitState): Practice[] {
  const custom = state.practices ?? [];
  const customIds = new Set(custom.map((p) => p.id));
  // defaults first (unless overridden by a custom of the same id), then custom
  return [...DEFAULT_PRACTICES.filter((p) => !customIds.has(p.id)), ...custom];
}

export function practiceById(state: ChiwitState, id: string): Practice | undefined {
  return allPractices(state).find((p) => p.id === id);
}

export function upsertPractice(state: ChiwitState, practice: Practice): ChiwitState {
  const practices = state.practices ?? [];
  const exists = practices.some((p) => p.id === practice.id);
  return {
    ...state,
    practices: exists
      ? practices.map((p) => (p.id === practice.id ? practice : p))
      : [...practices, practice],
  };
}

export function removePractice(state: ChiwitState, id: string): ChiwitState {
  return { ...state, practices: (state.practices ?? []).filter((p) => p.id !== id) };
}

function ensureDay(days: Record<string, DayLog>, date: string): DayLog {
  return days[date] ?? { date, things: {}, journal: [] };
}

// Toggle a practice onto/off a day. Logging twice removes it (no guilt, no count).
export function logPractice(state: ChiwitState, date: string, id: string, at = Date.now()): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDay(days, date) };
  const practices = { ...(day.practices ?? {}) };
  if (practices[id]) {
    delete practices[id];
  } else {
    practices[id] = { id, at };
  }
  day.practices = practices;
  days[date] = day;
  return { ...state, days };
}

export function setGratitude(state: ChiwitState, date: string, text: string): ChiwitState {
  const trimmed = text.trim();
  const days = { ...state.days };
  const day = { ...ensureDay(days, date) };
  if (trimmed) {
    day.gratitude = trimmed;
  } else {
    delete day.gratitude;
  }
  days[date] = day;
  return { ...state, days };
}

// Map a "moment" (breathe / name five / wind down) to the spirit practice it
// logs and the mindful-session kind it broadcasts.
export function momentToPractice(mode: MomentKind): { practiceId: string; kind: PracticeKind } {
  if (mode === 'breathe') return { practiceId: 'breathe', kind: 'breathwork' };
  if (mode === 'five') return { practiceId: 'ground', kind: 'grounding' };
  return { practiceId: 'meditate', kind: 'meditation' };
}
