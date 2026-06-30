import { describe, expect, it } from 'bun:test';
import type { ProgramSession } from '../db/schema.ts';
import { buildDaySplit, type DaySplitInput } from './split-rationale.ts';

function liftSession(dayIndex: number, label: string, focus: string): ProgramSession {
  return {
    id: `ps_${dayIndex}`,
    program_id: 'p1',
    day_index: dayIndex,
    label,
    template_id: `tpl_${dayIndex}`,
    modality: 'lift',
    target_meta_json: JSON.stringify({ lift_focus: focus }),
  };
}

function cardioSession(dayIndex: number): ProgramSession {
  return {
    id: `ps_${dayIndex}`,
    program_id: 'p1',
    day_index: dayIndex,
    label: 'Zone 2 run',
    template_id: '',
    modality: 'run',
    target_meta_json: JSON.stringify({ zone: 2, duration_s: 1800 }),
  };
}

// A classic upper/lower split: Mon lower, Wed upper, Fri lower.
const split: ProgramSession[] = [
  liftSession(0, 'Lower body · Strength', 'lower'),
  liftSession(2, 'Upper body · Strength', 'upper'),
  liftSession(4, 'Lower body · Hypertrophy', 'lower'),
];

const noReadiness = { band: 'unknown' as const, honest: false };

function input(partial: Partial<DaySplitInput> & Pick<DaySplitInput, 'dayIndex'>): DaySplitInput {
  return {
    todayIndex: partial.dayIndex,
    sessions: split,
    readiness: noReadiness,
    ...partial,
  };
}

describe('buildDaySplit — what a day trains', () => {
  it('derives movement patterns for a lower-body lift day from lift_focus', () => {
    const result = buildDaySplit(input({ dayIndex: 0 }));
    expect(result.isRest).toBe(false);
    expect(result.focusLabel).toBe('Lower body');
    expect(result.patterns).toEqual(['squat', 'hinge', 'single-leg', 'core']);
    expect(result.title).toBe('Lower body · Strength');
  });

  it('derives upper-body patterns from lift_focus', () => {
    const result = buildDaySplit(input({ dayIndex: 2 }));
    expect(result.focusLabel).toBe('Upper body');
    expect(result.patterns).toContain('horizontal-push');
    expect(result.patterns).toContain('vertical-pull');
  });

  it('treats a day with no session as rest', () => {
    const result = buildDaySplit(input({ dayIndex: 6 }));
    expect(result.isRest).toBe(true);
    expect(result.modality).toBe('rest');
    expect(result.patterns).toHaveLength(0);
    expect(result.rationale.toLowerCase()).toContain('rest');
  });

  it('labels cardio days as conditioning', () => {
    const result = buildDaySplit(input({ dayIndex: 0, sessions: [cardioSession(0)] }));
    expect(result.patterns).toEqual(['conditioning']);
    expect(result.category).toBe('cardio');
    expect(result.rationale.toLowerCase()).toContain('aerobic');
  });
});

describe('buildDaySplit — why a day is placed there', () => {
  it('explains antagonist placement: upper day follows a lower day', () => {
    const result = buildDaySplit(input({ dayIndex: 2 }));
    // Wed upper follows Mon lower → opposite-pattern recovery reasoning.
    expect(result.rationale.toLowerCase()).toContain('lower body');
    expect(result.rationale.toLowerCase()).toContain('recover');
  });

  it('counts the gap since the last same-category session', () => {
    // Two lower days, Mon (0) + Thu (3): Thu is 3 days on from the last lower day.
    const lowerOnly = [
      liftSession(0, 'Lower body · Strength', 'lower'),
      liftSession(3, 'Lower body · Volume', 'lower'),
    ];
    const result = buildDaySplit(input({ dayIndex: 3, sessions: lowerOnly }));
    expect(result.rationale).toContain('3 days');
    expect(result.rationale.toLowerCase()).toContain('lower-body session');
  });

  it('says the first session opens the week', () => {
    const lone = [liftSession(0, 'Full body', 'full')];
    const result = buildDaySplit(input({ dayIndex: 0, sessions: lone }));
    expect(result.rationale.toLowerCase()).toContain('opens your training week');
  });

  it('rest day between two sessions names both neighbours', () => {
    const result = buildDaySplit(input({ dayIndex: 1 })); // Tue rest, between Mon lower + Wed upper
    expect(result.isRest).toBe(true);
    expect(result.rationale.toLowerCase()).toContain('lower body');
    expect(result.rationale.toLowerCase()).toContain('upper body');
  });
});

describe('buildDaySplit — readiness only folds in for today, honestly', () => {
  it('adds a recovery clause for today when signals are honest', () => {
    const result = buildDaySplit(input({
      dayIndex: 0,
      todayIndex: 0,
      readiness: { band: 'primed', honest: true },
    }));
    expect(result.isToday).toBe(true);
    expect(result.rationale.toLowerCase()).toContain('recovery signals are green');
  });

  it('asserts nothing about recovery when signals are not honest', () => {
    const result = buildDaySplit(input({
      dayIndex: 0,
      todayIndex: 0,
      readiness: { band: 'unknown', honest: false },
    }));
    expect(result.rationale.toLowerCase()).not.toContain('recovery signals');
  });

  it('does not fold readiness into a non-today day even if honest', () => {
    const result = buildDaySplit(input({
      dayIndex: 4,
      todayIndex: 0,
      readiness: { band: 'primed', honest: true },
    }));
    expect(result.isToday).toBe(false);
    expect(result.rationale.toLowerCase()).not.toContain('recovery signals');
  });
});
