// Flavour-window calculations.
//
// Peak windows are off-roast, by roast level:
//   light  → 10–28 days
//   medium →  7–21 days
//   dark   →  5–14 days
// Espresso is denser and develops longer in the bag, so it adds 5 days to
// both ends of whichever window applies.
//
// These are folklore-grade thresholds — every coffee is different — but
// they're the right shape for a "where is this bag on the curve" read.

import type { BrewMethod, RoastLevel } from '../types.ts';

export type FreshnessStatus = 'too-fresh' | 'approaching-peak' | 'at-peak' | 'past-peak';

export interface Freshness {
  /** Whole days since the roast date (0 if undated or future-dated). */
  daysOffRoast: number;
  status: FreshnessStatus;
  /** Short display phrase the UI shows. */
  label: string;
  peakWindowStart: number;
  peakWindowEnd: number;
  /** Convenience tuple for <FreshnessBar window={…} />. */
  window: [number, number];
  /** Alias of daysOffRoast for the bar's marker. */
  day: number;
  /** Whether a roast date was available at all. */
  dated: boolean;
}

const WINDOWS: Record<RoastLevel, [number, number]> = {
  light: [10, 28],
  medium: [7, 21],
  dark: [5, 14],
};

const ESPRESSO_SHIFT = 5;

export function peakWindow(roastLevel: RoastLevel, method?: BrewMethod): [number, number] {
  const [start, end] = WINDOWS[roastLevel];
  if (method === 'espresso') return [start + ESPRESSO_SHIFT, end + ESPRESSO_SHIFT];
  return [start, end];
}

/** Whole days between an ISO roast date and `now`, floored, clamped at 0. */
export function daysSince(isoDate: string, now: Date = new Date()): number {
  const then = new Date(`${isoDate}T00:00:00Z`).getTime();
  if (Number.isNaN(then)) return 0;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diff = Math.floor((today - then) / 86_400_000);
  return diff < 0 ? 0 : diff;
}

function classify(day: number, start: number, end: number): { status: FreshnessStatus; label: string } {
  if (day < start) {
    // Within ~2 days of opening peak reads as "almost there".
    return start - day <= 2
      ? { status: 'approaching-peak', label: 'almost ready' }
      : { status: 'too-fresh', label: 'resting' };
  }
  if (day <= end) return { status: 'at-peak', label: 'brew now' };
  return { status: 'past-peak', label: 'past its best' };
}

export interface FreshnessInput {
  roastDate?: string;
  roastLevel: RoastLevel;
  /** When brewing as espresso the window shifts later. */
  method?: BrewMethod;
  now?: Date;
}

export function freshness({ roastDate, roastLevel, method, now }: FreshnessInput): Freshness {
  const [start, end] = peakWindow(roastLevel, method);
  if (!roastDate) {
    return {
      daysOffRoast: 0,
      status: 'too-fresh',
      label: 'add a roast date',
      peakWindowStart: start,
      peakWindowEnd: end,
      window: [start, end],
      day: 0,
      dated: false,
    };
  }
  const day = daysSince(roastDate, now ?? new Date());
  const { status, label } = classify(day, start, end);
  return {
    daysOffRoast: day,
    status,
    label,
    peakWindowStart: start,
    peakWindowEnd: end,
    window: [start, end],
    day,
    dated: true,
  };
}

export function freshnessExplain(f: Freshness): string {
  if (!f.dated) return 'add a roast date to see where this bag is on the curve.';
  switch (f.status) {
    case 'too-fresh':
      return `roasted ${f.daysOffRoast}d ago - still settling. give it until day ${f.peakWindowStart}.`;
    case 'approaching-peak':
      return `nearly there - peak opens around day ${f.peakWindowStart}.`;
    case 'at-peak':
      return `in its peak window (day ${f.peakWindowStart}-${f.peakWindowEnd}). brew it now.`;
    case 'past-peak':
      return `past the ideal window (closed day ${f.peakWindowEnd}). still fine - use it soon.`;
  }
}

export function freshnessAction(f: Freshness, gramsRemaining?: number, dose = 18): string {
  if (!f.dated) return 'add roast date';
  const brewsLeft = gramsRemaining != null ? Math.max(0, Math.floor(gramsRemaining / Math.max(1, dose))) : null;
  switch (f.status) {
    case 'too-fresh':
      return `rest ${Math.max(1, f.peakWindowStart - f.daysOffRoast)}d`;
    case 'approaching-peak':
      return 'brew tomorrow';
    case 'at-peak':
      return brewsLeft != null && brewsLeft > 6 ? 'brew or freeze some' : 'brew this week';
    case 'past-peak':
      return brewsLeft != null && brewsLeft > 0 ? `${brewsLeft} brew${brewsLeft === 1 ? '' : 's'} left - finish soon` : 'finish soon';
  }
}
