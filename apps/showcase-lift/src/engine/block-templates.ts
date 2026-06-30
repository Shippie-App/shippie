import type { Goal, Modality } from './types.ts';

// Internal types — not exported from types.ts
interface DayTemplate {
  modality: Modality;
  sport: string;
  intensity: 'hard' | 'moderate' | 'easy';
}

export interface BlockDescriptor {
  name: string;
  blockLengthWeeks: number;
  weeklyPattern: DayTemplate[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CARDIO_MODALITIES = ['run', 'swim', 'ride', 'walk', 'mobility'] as const;

function isCardio(s: string): s is Modality {
  return (CARDIO_MODALITIES as readonly string[]).includes(s);
}

/**
 * The cardio sports the user actually opted into (everything except 'lift').
 * Empty array ⇒ a pure-lift block with no aerobic "base" days.
 */
function cardioSportsFrom(sports: string[]): Modality[] {
  return sports.filter((s) => s !== 'lift' && isCardio(s)) as Modality[];
}

function liftDay(sport: string, intensity: 'hard' | 'moderate'): DayTemplate {
  return { modality: 'lift', sport, intensity };
}

function cardioDay(mod: Modality, intensity: 'hard' | 'moderate' | 'easy'): DayTemplate {
  return { modality: mod, sport: mod, intensity };
}

/** Interleave lifts and cardio (L C L C …) then append any leftovers. Keeps
 *  hard lift days off each other; load-balance refines adjacency later. */
function interleave(a: DayTemplate[], b: DayTemplate[]): DayTemplate[] {
  const out: DayTemplate[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const ai = a[i];
    if (ai !== undefined) {
      out.push(ai);
      i++;
    }
    const bj = b[j];
    if (bj !== undefined) {
      out.push(bj);
      j++;
    }
  }
  return out;
}

/** Cycle the first `n` entries of a pool (rotating). */
function take(pool: DayTemplate[], n: number): DayTemplate[] {
  const out: DayTemplate[] = [];
  if (pool.length === 0) return out;
  for (let k = 0; k < n; k++) {
    const d = pool[k % pool.length];
    if (d !== undefined) out.push(d);
  }
  return out;
}

/**
 * `n` cardio "base" days, rotating through the chosen sports so a lifter who
 * picked run+swim gets both. Mostly easy (aerobic base); at most one hard day
 * when `allowOneHard` and there are ≥2 cardio days.
 */
function buildCardioDays(n: number, sports: Modality[], allowOneHard: boolean): DayTemplate[] {
  const pool = sports.length > 0 ? sports : (['run'] as Modality[]);
  const days: DayTemplate[] = [];
  for (let k = 0; k < n; k++) {
    const mod = pool[k % pool.length] ?? ('run' as Modality);
    const intensity: 'hard' | 'easy' = allowOneHard && k === n - 1 && n >= 2 ? 'hard' : 'easy';
    days.push(cardioDay(mod, intensity));
  }
  return days;
}

// ---------------------------------------------------------------------------
// Lift-day pools per goal
// ---------------------------------------------------------------------------

const LIFT_MUSCLE: DayTemplate[] = [
  liftDay('upper', 'hard'),
  liftDay('lower', 'hard'),
  liftDay('full', 'moderate'),
  liftDay('upper', 'moderate'),
  liftDay('lower', 'moderate'),
];

const LIFT_STRENGTH: DayTemplate[] = [
  liftDay('squat+bench+row', 'hard'),
  liftDay('deadlift+press+pull', 'hard'),
  liftDay('squat+bench+row', 'moderate'),
  liftDay('deadlift+press+pull', 'moderate'),
  liftDay('squat+bench+row', 'hard'),
];

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Maps the user's goal + days/week + chosen sports to a weekly day pattern.
 *
 * Cardio sports actually selected are distributed as aerobic "base" days
 * (muscle/strength get a lift-dominant split with a couple of base days; the
 * block is named "… + base" when any cardio is present). Endurance/fitness are
 * cardio-led. Pure-lift selections produce pure-lift blocks.
 */
export function getBlockTemplate(
  goal: Goal,
  daysPerWeek: number,
  sports: string[],
): BlockDescriptor {
  const days = Math.max(1, Math.min(daysPerWeek, 7));
  const cardio = cardioSportsFrom(sports);
  const hasCardio = cardio.length > 0;

  switch (goal) {
    case 'muscle': {
      // ~60% lift, the remainder aerobic base.
      const liftN = hasCardio ? (days <= 3 ? days : days <= 5 ? 3 : 4) : days;
      const cardioN = days - liftN;
      const pattern = interleave(take(LIFT_MUSCLE, liftN), buildCardioDays(cardioN, cardio, false));
      return {
        name: cardioN > 0 ? 'Hypertrophy + base' : 'Hypertrophy block',
        blockLengthWeeks: 8,
        weeklyPattern: pattern,
      };
    }

    case 'strength': {
      // Lift-dominant; only a single easy base day, and only at high frequency.
      const liftN = hasCardio && days >= 6 ? days - 1 : days;
      const cardioN = days - liftN;
      const pattern = interleave(take(LIFT_STRENGTH, liftN), buildCardioDays(cardioN, cardio, false));
      return {
        name: cardioN > 0 ? 'Strength + base' : 'Strength block',
        blockLengthWeeks: 12,
        weeklyPattern: pattern,
      };
    }

    case 'endurance': {
      // Cardio-led, polarized; one strength session for durability.
      const liftN = days >= 3 ? 1 : 0;
      const cardioN = days - liftN;
      const cardioDays = buildCardioDays(cardioN, hasCardio ? cardio : (['run'] as Modality[]), true);
      const liftDays = liftN ? [liftDay('full', 'moderate')] : [];
      return {
        name: 'Endurance base',
        blockLengthWeeks: 12,
        weeklyPattern: interleave(cardioDays, liftDays).slice(0, days),
      };
    }

    case 'fitness': {
      // Even alternation of lift and cardio.
      const liftN = Math.ceil(days / 2);
      const cardioN = days - liftN;
      const liftPool = [liftDay('full', 'moderate'), liftDay('full', 'hard')];
      const pattern = interleave(
        take(liftPool, liftN),
        buildCardioDays(cardioN, hasCardio ? cardio : (['run'] as Modality[]), true),
      );
      return { name: 'General fitness', blockLengthWeeks: 8, weeklyPattern: pattern };
    }
  }
}
