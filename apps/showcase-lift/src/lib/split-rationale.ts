/**
 * Day-split rationale — deterministic "what + why" for any day of the plan week.
 *
 * Every value this produces is derived from real, on-device plan state:
 *   - WHAT a day trains → the active program's `program_sessions` rotation
 *     (`day_index`, `modality`, `label`, and `target_meta_json.lift_focus`),
 *     mapped through the same FOCUS_PATTERNS table the plan generator uses.
 *   - WHY it's placed there → the rotation's day-index gaps (days since the
 *     previous training day, days until the next) and the focus category of the
 *     adjacent training days (lower vs upper → antagonist recovery reasoning).
 *   - For *today* only, readiness band (honest signals) folds in.
 *
 * No copy is fabricated: if a day has no session it returns a rest rationale,
 * and if no readiness signal exists nothing about recovery is asserted. The
 * function is pure (clock + signals injected) so it is unit-testable.
 */
import type { ProgramSession } from '../db/schema.ts';
import type { LiftSessionFocus, Modality } from '../engine/types.ts';
import type { MovementPattern } from './training-profile.ts';
import { MOVEMENT_PATTERN_LABELS } from './training-profile.ts';
import type { ReadinessBand } from '../utils/readiness.ts';

/** Movement patterns each lift focus targets — mirrors coach-plan's table. */
const FOCUS_PATTERNS: Record<LiftSessionFocus, MovementPattern[]> = {
  upper: ['horizontal-push', 'horizontal-pull', 'vertical-pull', 'vertical-push'],
  lower: ['squat', 'hinge', 'single-leg', 'core'],
  full: ['squat', 'horizontal-push', 'horizontal-pull', 'hinge'],
  'squat-bench-row': ['squat', 'horizontal-push', 'horizontal-pull'],
  'deadlift-press-pull': ['hinge', 'vertical-push', 'vertical-pull'],
};

const CARDIO_MODALITIES: Modality[] = ['run', 'swim', 'ride', 'walk'];

export type DayCategory = 'lower' | 'upper' | 'full' | 'cardio' | 'mobility' | 'rest';

export interface DaySplitReadiness {
  band: ReadinessBand;
  honest: boolean;
}

export interface DaySplitInput {
  /** 0 = Mon … 6 = Sun — the day being viewed. */
  dayIndex: number;
  /** Today's Mon-based index, so the viewed day can be flagged + readiness folded. */
  todayIndex: number;
  /** The active program's canonical session rotation. */
  sessions: ProgramSession[];
  /** Readiness verdict (only used when viewing today). */
  readiness: DaySplitReadiness;
}

export interface DaySplit {
  dayIndex: number;
  isToday: boolean;
  isRest: boolean;
  modality: Modality | 'rest';
  /** Session label ("Lower body · Strength") or "Rest day". */
  title: string;
  category: DayCategory;
  /** Short focus name, e.g. "Lower body" / "Zone 2 run" / "Recovery". */
  focusLabel: string;
  /** Movement patterns this day trains (empty for rest). */
  patterns: MovementPattern[];
  /** Pattern labels joined for display ("Squat · Hinge · Single leg"). */
  patternSummary: string;
  /** Deterministic coach rationale for what this day trains and why it sits here. */
  rationale: string;
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function parseFocus(session: ProgramSession): LiftSessionFocus | null {
  if (!session.target_meta_json) return null;
  try {
    const meta = JSON.parse(session.target_meta_json) as { lift_focus?: string };
    const focus = meta.lift_focus;
    if (focus && focus in FOCUS_PATTERNS) return focus as LiftSessionFocus;
  } catch {
    /* malformed meta — fall through to default */
  }
  return null;
}

function patternsForSession(session: ProgramSession): MovementPattern[] {
  if (session.modality && session.modality !== 'lift') return ['conditioning'];
  const focus = parseFocus(session);
  return focus ? FOCUS_PATTERNS[focus] : FOCUS_PATTERNS.full;
}

function categoryForSession(session: ProgramSession): DayCategory {
  const modality = session.modality ?? 'lift';
  if (modality === 'mobility') return 'mobility';
  if (CARDIO_MODALITIES.includes(modality)) return 'cardio';
  const focus = parseFocus(session);
  if (focus === 'lower') return 'lower';
  if (focus === 'upper') return 'upper';
  return 'full';
}

function focusLabelForSession(session: ProgramSession): string {
  const modality = session.modality ?? 'lift';
  if (modality === 'mobility') return 'Mobility';
  if (CARDIO_MODALITIES.includes(modality)) {
    const sport = modality === 'run' ? 'run' : modality === 'swim' ? 'swim' : modality === 'ride' ? 'ride' : 'walk';
    return `Easy ${sport}`;
  }
  switch (parseFocus(session)) {
    case 'lower': return 'Lower body';
    case 'upper': return 'Upper body';
    case 'full': return 'Full body';
    case 'squat-bench-row': return 'Squat · bench · row';
    case 'deadlift-press-pull': return 'Deadlift · press · pull';
    default: return 'Strength';
  }
}

/** "a, b and c" with an optional cap. */
function joinNatural(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function patternWords(patterns: MovementPattern[]): string {
  const labels = patterns.slice(0, 3).map((p) => MOVEMENT_PATTERN_LABELS[p].toLowerCase());
  return joinNatural(labels);
}

function categoryWord(category: DayCategory): string {
  switch (category) {
    case 'lower': return 'lower-body';
    case 'upper': return 'upper-body';
    case 'cardio': return 'cardio';
    case 'mobility': return 'mobility';
    default: return 'training';
  }
}

function readinessClause(band: ReadinessBand): string {
  switch (band) {
    case 'primed': return ' Recovery signals are green — a good day to chase the top set.';
    case 'ready': return " You're well recovered, so run it as written.";
    case 'hold': return " Recovery's only middling — hit the prescribed reps and skip the extras.";
    case 'caution': return " Recovery's down today — keep the loads light and the reps clean.";
    default: return '';
  }
}

/** Sorted ascending list of day indices that carry a session. */
function trainingDayIndices(sessions: ProgramSession[]): number[] {
  return [...new Set(sessions.map((s) => s.day_index))].sort((a, b) => a - b);
}

function sessionAt(sessions: ProgramSession[], dayIndex: number): ProgramSession | null {
  return sessions.find((s) => s.day_index === dayIndex) ?? null;
}

/**
 * Previous training day relative to `dayIndex`, wrapping into the prior week.
 * Returns the session and the gap in days (>= 1), or null when no other days.
 */
function previousTrainingDay(
  sessions: ProgramSession[],
  days: number[],
  dayIndex: number,
): { session: ProgramSession; gap: number } | null {
  const others = days.filter((d) => d !== dayIndex);
  if (others.length === 0) return null;
  const before = others.filter((d) => d < dayIndex);
  const idx = before.length > 0 ? before[before.length - 1]! : others[others.length - 1]!;
  const gap = before.length > 0 ? dayIndex - idx : dayIndex + (7 - idx);
  const session = sessionAt(sessions, idx);
  return session ? { session, gap } : null;
}

/** Next training day relative to `dayIndex`, wrapping into the following week. */
function nextTrainingDay(
  sessions: ProgramSession[],
  days: number[],
  dayIndex: number,
): { session: ProgramSession; gap: number } | null {
  const others = days.filter((d) => d !== dayIndex);
  if (others.length === 0) return null;
  const after = others.filter((d) => d > dayIndex);
  const idx = after.length > 0 ? after[0]! : others[0]!;
  const gap = after.length > 0 ? idx - dayIndex : idx + (7 - dayIndex);
  const session = sessionAt(sessions, idx);
  return session ? { session, gap } : null;
}

function plural(n: number): string {
  return n === 1 ? 'day' : 'days';
}

/**
 * Build the "what + why" split for a single day. Pure and deterministic.
 */
export function buildDaySplit(input: DaySplitInput): DaySplit {
  const { dayIndex, todayIndex, sessions, readiness } = input;
  const isToday = dayIndex === todayIndex;
  const days = trainingDayIndices(sessions);
  const session = sessionAt(sessions, dayIndex);

  if (!session) {
    // ── Rest day ───────────────────────────────────────────────────────────
    const prev = previousTrainingDay(sessions, days, dayIndex);
    const next = nextTrainingDay(sessions, days, dayIndex);
    const lead = isToday ? 'Planned rest day.' : 'Rest day.';
    let body: string;
    if (prev && next) {
      body = ` It sits between your ${focusLabelForSession(prev.session).toLowerCase()} and ${focusLabelForSession(next.session).toLowerCase()} days, so you come into ${focusLabelForSession(next.session).toLowerCase()} recovered.`;
    } else if (next) {
      body = ` A day off before your ${focusLabelForSession(next.session).toLowerCase()} session keeps fatigue in check.`;
    } else if (prev) {
      body = ` It lets your last session settle before the next block of work.`;
    } else {
      body = ` No session scheduled — recovery is the work today.`;
    }
    const readinessNote = isToday && readiness.honest && (readiness.band === 'hold' || readiness.band === 'caution')
      ? ' Recovery signals back the easy day.'
      : '';
    return {
      dayIndex,
      isToday,
      isRest: true,
      modality: 'rest',
      title: `${DAY_NAMES[dayIndex] ?? 'Day'} · rest`,
      category: 'rest',
      focusLabel: 'Rest',
      patterns: [],
      patternSummary: 'Recovery',
      rationale: `${lead}${body}${readinessNote}`,
    };
  }

  // ── Training day ───────────────────────────────────────────────────────────
  const modality = session.modality ?? 'lift';
  const category = categoryForSession(session);
  const focusLabel = focusLabelForSession(session);
  const patterns = patternsForSession(session);
  const patternSummary = patterns.map((p) => MOVEMENT_PATTERN_LABELS[p]).join(' · ');

  const whenWord = isToday ? 'today' : (DAY_NAMES[dayIndex] ?? 'this day');
  let lead: string;
  if (category === 'cardio') {
    lead = `${focusLabel} ${whenWord} — aerobic conditioning to build your base.`;
  } else if (category === 'mobility') {
    lead = `Mobility ${whenWord} — gentle range work to keep tissues healthy.`;
  } else {
    lead = `${focusLabel} ${whenWord} — ${patternWords(patterns)}.`;
  }

  const prev = previousTrainingDay(sessions, days, dayIndex);
  let placement: string;
  if (!prev) {
    placement = ' It opens your training week.';
  } else {
    const prevCategory = categoryForSession(prev.session);
    const antagonistPair =
      (category === 'lower' && prevCategory === 'upper') ||
      (category === 'upper' && prevCategory === 'lower');
    if (antagonistPair) {
      placement = ` It follows your ${focusLabelForSession(prev.session).toLowerCase()} day, so those muscles recover while you train the opposite pattern.`;
    } else if (prevCategory === category && category !== 'full') {
      placement = ` That's ${prev.gap} ${plural(prev.gap)} on from your last ${categoryWord(category)} session — recovered enough to add a little.`;
    } else {
      placement = ` It's ${prev.gap} ${plural(prev.gap)} on from your last session (${focusLabelForSession(prev.session).toLowerCase()}), so you come in fresh.`;
    }
  }

  const readinessNote = isToday && readiness.honest ? readinessClause(readiness.band) : '';

  return {
    dayIndex,
    isToday,
    isRest: false,
    modality,
    title: session.label,
    category,
    focusLabel,
    patterns,
    patternSummary,
    rationale: `${lead}${placement}${readinessNote}`,
  };
}
