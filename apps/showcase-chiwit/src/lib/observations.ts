// Pure observation engine — no streak mechanics, no numeric mood exports
import type { DayLog, AmbientEvent } from './store';
import { localDate } from './store';

export const MIN_EVIDENCE = 7;

export interface Observation {
  id: string;
  icon: string; // emoji
  text: string;
  evidence: string;
  microcopy: string; // MUST end with "just something noticed" or "worth knowing, nothing more"
}

// Mood ranking is ONLY used internally in this module — never exported
const MOOD_RANK: Record<string, number> = {
  heavy: 1,
  low: 2,
  okay: 3,
  light: 4,
  bright: 5,
};

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

// Rule 1: Movement–mood correlation
function movementMood(
  days: Record<string, DayLog>,
  dismissed: string[],
): Observation | null {
  const id = 'obs:movement-mood';
  if (dismissed.includes(id)) return null;

  const movedWithMood: number[] = [];
  const stationaryWithMood: number[] = [];

  for (const day of Object.values(days)) {
    if (!day.mood) continue;
    const rank = MOOD_RANK[day.mood];
    if (rank === undefined) continue;
    const moved = Object.values(day.things).some(
      (t) => t.kind === 'movement' && t.action === 'done',
    );
    if (moved) {
      movedWithMood.push(rank);
    } else {
      stationaryWithMood.push(rank);
    }
  }

  if (movedWithMood.length + stationaryWithMood.length < MIN_EVIDENCE) return null;
  if (movedWithMood.length < 3 || stationaryWithMood.length < 3) return null;

  const movedAvg = avg(movedWithMood);
  const stationaryAvg = avg(stationaryWithMood);

  // Only surface if mood on moved days skews lighter
  if (movedAvg <= stationaryAvg) return null;

  return {
    id,
    icon: '🚶',
    text: 'Movement and lighter days tend to overlap for you.',
    evidence: `Across ${movedWithMood.length} days with movement logged, your mood averaged higher than on the ${stationaryWithMood.length} days without.`,
    microcopy: 'just something noticed',
  };
}

// Rule 2: Journal on heavy days
function journalHeavy(
  days: Record<string, DayLog>,
  dismissed: string[],
): Observation | null {
  const id = 'obs:journal-heavy';
  if (dismissed.includes(id)) return null;

  const heavyLowDays = Object.values(days).filter(
    (d) => d.mood === 'heavy' || d.mood === 'low',
  );

  if (heavyLowDays.length < MIN_EVIDENCE) return null;

  const journaledCount = heavyLowDays.filter((d) => d.journal.length > 0).length;
  if (journaledCount / heavyLowDays.length <= 0.5) return null;

  return {
    id,
    icon: '📓',
    text: 'You tend to write on harder days.',
    evidence: `On ${journaledCount} of your ${heavyLowDays.length} heavier or lower days, you opened the journal.`,
    microcopy: 'worth knowing, nothing more',
  };
}

// Rule 3: Late caffeine → short sleep
function coffeeSleep(
  days: Record<string, DayLog>,
  ambient: AmbientEvent[],
  dismissed: string[],
): Observation | null {
  const id = 'obs:coffee-sleep';
  if (dismissed.includes(id)) return null;

  // Find late caffeine events (after 15:00 local)
  const lateCoffeeByDate = new Set<string>();
  for (const event of ambient) {
    if (event.kind !== 'coffee-brewed' && event.kind !== 'caffeine-logged') continue;
    const d = new Date(event.at);
    if (d.getHours() >= 15) {
      const dateKey =
        d.getFullYear() +
        '-' +
        String(d.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getDate()).padStart(2, '0');
      lateCoffeeByDate.add(dateKey);
    }
  }

  // Find days with short sleep (<6.5h) where sleep was logged
  let coOccurrences = 0;
  for (const [date, day] of Object.entries(days)) {
    if (!lateCoffeeByDate.has(date)) continue;
    const sleepEntry = day.things['sleep'];
    if (!sleepEntry || sleepEntry.action !== 'done') continue;
    const detail = sleepEntry.detail ?? '';
    const match = detail.match(/^([\d.]+)h/);
    if (!match || !match[1]) continue;
    const hours = parseFloat(match[1]);
    if (hours < 6.5) coOccurrences++;
  }

  if (coOccurrences < 3) return null;

  return {
    id,
    icon: '☕',
    text: 'Late coffees seem to be shortening your sleep.',
    evidence: `${coOccurrences} times this week a late coffee was followed by less than 6.5 hours of sleep.`,
    microcopy: 'worth knowing, nothing more',
  };
}

// Medication adherence over the last N days (default 7).
// Returns days where medication was marked 'done' out of days that have any log.
export function medAdherence(
  days: Record<string, DayLog>,
  windowDays = 7,
  today: Date = new Date(),
): { taken: number; window: number } {
  let taken = 0;
  for (let i = windowDays - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    if (days[localDate(d)]?.things['medication']?.action === 'done') taken++;
  }
  return { taken, window: windowDays };
}

// Rule 4: Fuller rest overlapping lighter days (holistic sleep–mood)
function restMood(
  days: Record<string, DayLog>,
  dismissed: string[],
): Observation | null {
  const id = 'obs:rest-mood';
  if (dismissed.includes(id)) return null;

  const fullerWithMood: number[] = [];
  const shorterWithMood: number[] = [];

  for (const day of Object.values(days)) {
    if (!day.mood) continue;
    const rank = MOOD_RANK[day.mood];
    if (rank === undefined) continue;
    const sleep = day.things['sleep'];
    if (!sleep || sleep.action !== 'done') continue;
    const m = (sleep.detail ?? '').match(/^([\d.]+)h/);
    if (!m || !m[1]) continue;
    const hours = parseFloat(m[1]);
    if (hours >= 7) {
      fullerWithMood.push(rank);
    } else {
      shorterWithMood.push(rank);
    }
  }

  if (fullerWithMood.length + shorterWithMood.length < MIN_EVIDENCE) return null;
  if (fullerWithMood.length < 3 || shorterWithMood.length < 3) return null;

  const fullerAvg = avg(fullerWithMood);
  const shorterAvg = avg(shorterWithMood);

  // Only surface if mood on fuller-rest nights skews lighter
  if (fullerAvg <= shorterAvg) return null;

  return {
    id,
    icon: '🌙',
    text: 'Fuller nights of rest and lighter days tend to overlap for you.',
    evidence: `Across ${fullerWithMood.length} nights of seven hours or more, your mood averaged higher than on the ${shorterWithMood.length} shorter nights.`,
    microcopy: 'just something noticed',
  };
}

// Holistic week-at-a-glance: the little things tended to over the last N days.
// Mood is intentionally left to the arc above — this is the balance of care, not a score.
export function weekRhythms(
  days: Record<string, DayLog>,
  windowDays = 7,
  today: Date = new Date(),
): { restedNights: number; movedDays: number; glasses: number; notesKept: number; practiceDays: number } {
  let restedNights = 0;
  let movedDays = 0;
  let glasses = 0;
  let notesKept = 0;
  let practiceDays = 0;
  for (let i = windowDays - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const day = days[localDate(d)];
    if (!day) continue;
    if (day.things['sleep']?.action === 'done') restedNights++;
    if (Object.values(day.things).some((t) => t.kind === 'movement' && t.action === 'done')) movedDays++;
    const w = day.things['water'];
    if (w?.action === 'done') glasses += w.count ?? 0;
    notesKept += day.journal.length;
    if (Object.keys(day.practices ?? {}).length > 0) practiceDays++;
  }
  return { restedNights, movedDays, glasses, notesKept, practiceDays };
}

export function computeObservations(
  days: Record<string, DayLog>,
  ambient: AmbientEvent[],
  dismissed: string[],
): Observation[] {
  const results: Observation[] = [];

  const mm = movementMood(days, dismissed);
  if (mm) results.push(mm);

  const jh = journalHeavy(days, dismissed);
  if (jh) results.push(jh);

  const cs = coffeeSleep(days, ambient, dismissed);
  if (cs) results.push(cs);

  const rm = restMood(days, dismissed);
  if (rm) results.push(rm);

  return results;
}
