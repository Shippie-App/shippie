// Check-in state helper — pure, no React.
//
// Drives the friendly status copy for the mood-first check-in:
// mood alone = complete; the three deepens are optional additions.
// Nothing here is obligatory language — skipping is always fine.

import type { DayLog } from './store';

export interface CheckInState {
  moodSet: boolean;
  deepened: {
    littleThings: boolean; // water / med / movement / sleep
    reflect: boolean;      // gratitude / journal / practices
    body: boolean;         // energy / symptoms
  };
  /** Always non-obligatory; inviting when empty, affirming once checked in. */
  gentleNudge: string;
}

function hasLittleThings(day: DayLog | undefined): boolean {
  if (!day) return false;
  if (day.things['medication']) return true;
  if (day.things['water']?.action === 'done' && (day.things['water'].count ?? 0) >= 1) return true;
  if (day.things['movement']?.action === 'done') return true;
  if (day.things['sleep']?.action === 'done') return true;
  return false;
}

function hasReflect(day: DayLog | undefined): boolean {
  if (!day) return false;
  if (day.gratitude) return true;
  if (day.journal.length > 0) return true;
  if (Object.keys(day.practices ?? {}).length > 0) return true;
  return false;
}

function hasBody(day: DayLog | undefined): boolean {
  if (!day) return false;
  if (day.energy) return true;
  if ((day.symptoms ?? []).length > 0) return true;
  return false;
}

function buildNudge(
  moodSet: boolean,
  littleThings: boolean,
  reflect: boolean,
  body: boolean,
): string {
  if (!moodSet) return 'how are you today?';
  const deepenCount = [littleThings, reflect, body].filter(Boolean).length;
  if (deepenCount === 0) return "you checked in. that's enough.";
  if (deepenCount === 1) return 'a little more, noted.';
  if (deepenCount === 2) return "you're taking good care.";
  return 'a full check-in. thank you.';
}

export function checkInState(day: DayLog | undefined): CheckInState {
  const moodSet = !!day?.mood;
  const littleThings = hasLittleThings(day);
  const reflect = hasReflect(day);
  const body = hasBody(day);
  return {
    moodSet,
    deepened: { littleThings, reflect, body },
    gentleNudge: buildNudge(moodSet, littleThings, reflect, body),
  };
}
