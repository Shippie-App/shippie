// Garden data layer — v1 model (replaces old daily-pulse model)

export type MoodWord = 'heavy' | 'low' | 'okay' | 'light' | 'bright';
export type ThingKind = 'medication' | 'water' | 'movement' | 'sleep' | string;

export type EnergyWord = 'drained' | 'low' | 'steady' | 'good' | 'wired';

export interface SymptomEntry {
  id: string;
  label: string;
  at: number;
}

export interface DayLog {
  date: string;                      // YYYY-MM-DD local
  mood?: MoodWord;
  things: Record<string, ThingEntry>;
  journal: JournalEntry[];
  intention?: string;
  words?: string[];                  // adopted words noted today (additive, optional)
  moodContext?: string;              // optional single-value mood context (additive)
  practices?: Record<string, import('./practices').PracticeEntry>; // spirit-lane practices logged today
  gratitude?: string;                // one-line "something good today"
  symptoms?: SymptomEntry[];         // optional, neutral symptom notes
  energy?: EnergyWord;               // body energy in words, never numbers
}

export interface ThingEntry {
  kind: ThingKind;
  action: 'done' | 'skipped';
  count?: number;
  detail?: string;
  at: number;
}

export interface JournalEntry {
  id: string;
  text: string;
  at: number;
}

export interface AmbientEvent {
  kind: string;
  sourceApp: string;
  at: number;
  payload?: Record<string, unknown>;
}

export interface Letter {
  id: string;
  weekEnding: string;
  body: string;
  pills: string[];
  arc: (MoodWord | null)[];
}

export type MomentKind = 'breathe' | 'five' | 'winddown';

export interface MindfulMoment {
  kind: MomentKind;
  at: number;
}

export interface CareThing {
  id: string;
  label: string;
}

export interface ChiwitState {
  version: 2;
  days: Record<string, DayLog>;
  adoptedWords: string[];
  letters: Letter[];
  dismissedObservations: string[];
  ambient: AmbientEvent[];
  exports: { kind: 'therapy-export' | 'clinician-summary'; at: number }[];
  hintsSeen?: string[];
  moments?: MindfulMoment[];
  customThings?: CareThing[];
  practices?: import('./practices').Practice[]; // user-added practices (defaults live in practices.ts)
  aiConsent?: boolean;                           // opt-in flag for AI features
  intents?: import('./coach').GrowthIntent[];    // declared growth areas (coach layer)
  coachSteps?: import('./coach').CoachStep[];    // small daily steps along the path
  coachPersona?: import('./coach').CoachPersona; // chosen coach voice (gentle/direct/reflective)
}

export const STORAGE_KEY = 'shippie.chiwit.garden.v1';
export const OLD_KEY = 'shippie.chiwit.daily-pulse.v1';

export function emptyState(): ChiwitState {
  return {
    version: 2,
    days: {},
    adoptedWords: [],
    letters: [],
    dismissedObservations: [],
    ambient: [],
    exports: [],
    hintsSeen: [],
    moments: [],
    customThings: [],
    practices: [],
    aiConsent: false,
    intents: [],
    coachSteps: [],
    coachPersona: 'gentle',
  };
}

function healState(state: ChiwitState): ChiwitState {
  return {
    ...state,
    version: 2,
    days: state.days ?? {},
    adoptedWords: state.adoptedWords ?? [],
    letters: state.letters ?? [],
    dismissedObservations: state.dismissedObservations ?? [],
    ambient: state.ambient ?? [],
    exports: state.exports ?? [],
    hintsSeen: state.hintsSeen ?? [],
    moments: state.moments ?? [],
    customThings: state.customThings ?? [],
    practices: state.practices ?? [],
    aiConsent: state.aiConsent ?? false,
    intents: state.intents ?? [],
    coachSteps: state.coachSteps ?? [],
    coachPersona: state.coachPersona ?? 'gentle',
  };
}

export function localDate(d: Date = new Date()): string {
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

export function todayLocal(): string {
  return localDate();
}

export function loadState(): ChiwitState {
  if (typeof localStorage === 'undefined') return emptyState();

  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { version?: number } & Record<string, unknown>;
      // v1 → v2 is purely additive: heal backfills the new fields, keeps all days.
      if (parsed.version !== 1 && parsed.version !== 2) return emptyState();
      return healState(parsed as unknown as ChiwitState);
    } catch {
      return emptyState();
    }
  }

  // First load — STORAGE_KEY not found. Check for old pulse data.
  // one-time lossless import: old hydration entries → water count; numeric moods discarded — cannot become words honestly
  const state = emptyState();
  const oldRaw = localStorage.getItem(OLD_KEY);
  if (oldRaw) {
    try {
      const oldData = JSON.parse(oldRaw) as {
        entries?: Array<{
          kind: string;
          date?: string;
          value?: number;
          amount?: number;
          createdAt?: number;
        }>;
        checkins?: unknown[];
      };

      if (Array.isArray(oldData.entries)) {
        const waterEntries = oldData.entries.filter(
          (e) => e.kind === 'hydration' || e.kind === 'water',
        );

        const byDate: Record<string, number> = {};
        for (const entry of waterEntries) {
          const date = entry.date ?? todayLocal();
          byDate[date] = (byDate[date] ?? 0) + (entry.value ?? 1);
        }

        for (const [date, count] of Object.entries(byDate)) {
          if (!state.days[date]) {
            state.days[date] = { date, things: {}, journal: [] };
          }
          state.days[date].things['water'] = {
            kind: 'water',
            action: 'done',
            count,
            at: Date.now(),
          };
        }
      }
    } catch {
      // Old data malformed — start fresh, no import
    }
  }

  // Persist the freshly-migrated state so next load uses STORAGE_KEY
  saveState(state);
  return state;
}

export function markHintSeen(state: ChiwitState, id: string): ChiwitState {
  const hintsSeen = state.hintsSeen ?? [];
  if (hintsSeen.includes(id)) return state;
  return { ...state, hintsSeen: [...hintsSeen, id] };
}

export function recordMoment(state: ChiwitState, kind: MomentKind, at = Date.now()): ChiwitState {
  return { ...state, moments: [...(state.moments ?? []), { kind, at }] };
}

export function upsertCustomThing(state: ChiwitState, thing: CareThing): ChiwitState {
  const customThings = state.customThings ?? [];
  const exists = customThings.some((t) => t.id === thing.id);
  return {
    ...state,
    customThings: exists
      ? customThings.map((t) => t.id === thing.id ? thing : t)
      : [...customThings, thing],
  };
}

export function removeCustomThing(state: ChiwitState, id: string): ChiwitState {
  return { ...state, customThings: (state.customThings ?? []).filter((thing) => thing.id !== id) };
}

function ensureDayLog(days: Record<string, DayLog>, date: string): DayLog {
  return days[date] ?? { date, things: {}, journal: [] };
}

export function addSymptom(state: ChiwitState, date: string, label: string, at = Date.now()): ChiwitState {
  const trimmed = label.trim();
  if (!trimmed) return state;
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  day.symptoms = [...(day.symptoms ?? []), { id: crypto.randomUUID(), label: trimmed, at }];
  days[date] = day;
  return { ...state, days };
}

export function removeSymptom(state: ChiwitState, date: string, id: string): ChiwitState {
  const existing = state.days[date];
  if (!existing) return state;
  const days = { ...state.days };
  days[date] = { ...existing, symptoms: (existing.symptoms ?? []).filter((s) => s.id !== id) };
  return { ...state, days };
}

export function setEnergy(state: ChiwitState, date: string, word: EnergyWord): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  day.energy = day.energy === word ? undefined : word;
  days[date] = day;
  return { ...state, days };
}

// ── Day-log mutation actions (canonical, exported) ─────────────────────────
// These are the single source of truth for every write to a DayLog field.
// Deepen components import and call these directly; test suites test these
// directly. This structural coupling prevents silent data-loss when the UI
// is refactored.

export const SLEEP_MIN = 3;
export const SLEEP_MAX = 14;
export const SLEEP_DEFAULT = 7;

/** Parse sleep hours from the standard `"7h"` detail format. */
export function sleepHoursOf(day: DayLog | undefined, fallback = SLEEP_DEFAULT): number {
  const entry = day?.things['sleep'];
  if (!entry || entry.action !== 'done') return fallback;
  const m = (entry.detail ?? '').match(/^([\d.]+)h/);
  if (m?.[1]) return parseFloat(m[1]);
  return fallback;
}

/** Increment water count by 1. */
export function incrementWater(state: ChiwitState, date: string, at = Date.now()): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  const prev = day.things['water'];
  const prevCount = prev?.action === 'done' ? (prev.count ?? 0) : 0;
  day.things = {
    ...day.things,
    water: { kind: 'water', action: 'done', count: prevCount + 1, at },
  };
  days[date] = day;
  return { ...state, days };
}

/**
 * Cycle medication: none → done → skipped → none.
 * Returns the new state AND the resulting action so callers can broadcast.
 */
export function cycleMed(state: ChiwitState, date: string, at = Date.now()): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  const cur = day.things['medication'];
  const things = { ...day.things };
  if (!cur) {
    things['medication'] = { kind: 'medication', action: 'done', at };
  } else if (cur.action === 'done') {
    things['medication'] = { kind: 'medication', action: 'skipped', at };
  } else {
    delete things['medication'];
  }
  day.things = things;
  days[date] = day;
  return { ...state, days };
}

/**
 * Toggle movement done/removed.
 * Returns `{ state, added }` — `added` tells the caller to broadcast.
 */
export function toggleMovementEntry(
  state: ChiwitState,
  date: string,
  at = Date.now(),
): { state: ChiwitState; added: boolean } {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  const things = { ...day.things };
  const wasOn = things['movement']?.action === 'done';
  if (wasOn) {
    delete things['movement'];
  } else {
    things['movement'] = { kind: 'movement', action: 'done', at };
  }
  day.things = things;
  days[date] = day;
  return { state: { ...state, days }, added: !wasOn };
}

/**
 * Toggle sleep done/removed. When newly added, uses `defaultHours`.
 * Returns `{ state, added }` — `added` tells the caller to broadcast.
 */
export function toggleSleepEntry(
  state: ChiwitState,
  date: string,
  defaultHours = SLEEP_DEFAULT,
  at = Date.now(),
): { state: ChiwitState; added: boolean } {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  const things = { ...day.things };
  const wasOn = things['sleep']?.action === 'done';
  if (wasOn) {
    delete things['sleep'];
  } else {
    things['sleep'] = { kind: 'sleep', action: 'done', detail: `${defaultHours}h`, at };
  }
  day.things = things;
  days[date] = day;
  return { state: { ...state, days }, added: !wasOn };
}

/**
 * Set sleep hours (clamps to SLEEP_MIN–SLEEP_MAX, steps of 0.5).
 * Marks sleep as 'done' in the detail field using the canonical `"${n}h"` format.
 */
export function setSleepHours(
  state: ChiwitState,
  date: string,
  hours: number,
  at?: number,
): ChiwitState {
  const clamped = Math.min(SLEEP_MAX, Math.max(SLEEP_MIN, Math.round(hours * 2) / 2));
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  const things = { ...day.things };
  things['sleep'] = {
    kind: 'sleep',
    action: 'done',
    detail: `${clamped}h`,
    at: at ?? things['sleep']?.at ?? Date.now(),
  };
  day.things = things;
  days[date] = day;
  return { ...state, days };
}

/** Set mood for a day. Does NOT call markHintSeen — callers do that. */
export function setDayMood(state: ChiwitState, date: string, mood: MoodWord): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  days[date] = { ...day, mood };
  return { ...state, days };
}

/** Toggle mood context (tap same to deselect). */
export function setDayMoodContext(state: ChiwitState, date: string, ctx: string): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  days[date] = { ...day, moodContext: day.moodContext === ctx ? undefined : ctx };
  return { ...state, days };
}

/** Add a journal entry. Ignores empty text. */
export function addJournalEntry(
  state: ChiwitState,
  date: string,
  text: string,
  at = Date.now(),
): ChiwitState {
  const trimmed = text.trim();
  if (!trimmed) return state;
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  days[date] = { ...day, journal: [...day.journal, { id: crypto.randomUUID(), text: trimmed, at }] };
  return { ...state, days };
}

/** Remove a journal entry by id. */
export function deleteJournalEntry(state: ChiwitState, date: string, id: string): ChiwitState {
  const existing = state.days[date];
  if (!existing) return state;
  const days = { ...state.days };
  days[date] = { ...existing, journal: existing.journal.filter((e) => e.id !== id) };
  return { ...state, days };
}

/** Toggle an adopted word noted for the day. */
export function toggleAdoptedWord(state: ChiwitState, date: string, word: string): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  const cur = day.words ?? [];
  days[date] = {
    ...day,
    words: cur.includes(word) ? cur.filter((w) => w !== word) : [...cur, word],
  };
  return { ...state, days };
}

/** Log the "bad day mode — i'm here" presence marker. */
export function logPresence(state: ChiwitState, date: string, at = Date.now()): ChiwitState {
  const days = { ...state.days };
  const day = { ...ensureDayLog(days, date) };
  day.things = {
    ...day.things,
    presence: { kind: 'presence', action: 'done', detail: 'bad day mode', at },
  };
  days[date] = day;
  return { ...state, days };
}

export function saveState(state: ChiwitState): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

let _saveTimer: ReturnType<typeof setTimeout> | null = null;

export function debouncedSave(state: ChiwitState, ms = 300): void {
  if (_saveTimer !== null) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => {
    saveState(state);
    _saveTimer = null;
  }, ms);
}
