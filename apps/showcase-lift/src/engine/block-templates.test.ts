import { describe, it, expect } from 'bun:test';
import { getBlockTemplate } from './block-templates.ts';
import type { BlockDescriptor } from './block-templates.ts';

const GOALS = ['muscle', 'strength', 'endurance', 'fitness'] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isValidDescriptor(d: BlockDescriptor, daysPerWeek: number): boolean {
  return (
    typeof d.name === 'string' &&
    d.name.length > 0 &&
    d.blockLengthWeeks > 0 &&
    d.weeklyPattern.length === daysPerWeek
  );
}

// ---------------------------------------------------------------------------
// All goals — structural validity
// ---------------------------------------------------------------------------

describe('getBlockTemplate — structural validity', () => {
  it('muscle: returns a valid BlockDescriptor for 3 days/week', () => {
    const result = getBlockTemplate('muscle', 3, ['run']);
    expect(isValidDescriptor(result, 3)).toBe(true);
  });

  it('strength: returns a valid BlockDescriptor for 3 days/week', () => {
    const result = getBlockTemplate('strength', 3, ['run']);
    expect(isValidDescriptor(result, 3)).toBe(true);
  });

  it('endurance: returns a valid BlockDescriptor for 3 days/week', () => {
    const result = getBlockTemplate('endurance', 3, ['run']);
    expect(isValidDescriptor(result, 3)).toBe(true);
  });

  it('fitness: returns a valid BlockDescriptor for 3 days/week', () => {
    const result = getBlockTemplate('fitness', 3, ['run']);
    expect(isValidDescriptor(result, 3)).toBe(true);
  });

  it('all goals produce a truthy name', () => {
    for (const goal of GOALS) {
      const { name } = getBlockTemplate(goal, 3, ['run']);
      expect(name).toBeTruthy();
    }
  });

  it('all goals produce blockLengthWeeks > 0', () => {
    for (const goal of GOALS) {
      const { blockLengthWeeks } = getBlockTemplate(goal, 3, ['run']);
      expect(blockLengthWeeks).toBeGreaterThan(0);
    }
  });

  it('weeklyPattern.length equals daysPerWeek for all goals', () => {
    for (const goal of GOALS) {
      const { weeklyPattern } = getBlockTemplate(goal, 4, ['run']);
      expect(weeklyPattern.length).toBe(4);
    }
  });
});

// ---------------------------------------------------------------------------
// muscle
// ---------------------------------------------------------------------------

describe('getBlockTemplate — muscle', () => {
  it('has at least some lift days', () => {
    const { weeklyPattern } = getBlockTemplate('muscle', 5, ['run']);
    const liftDays = weeklyPattern.filter((d) => d.modality === 'lift');
    expect(liftDays.length).toBeGreaterThan(0);
  });

  it('blockLengthWeeks === 8', () => {
    const { blockLengthWeeks } = getBlockTemplate('muscle', 3, ['run']);
    expect(blockLengthWeeks).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// strength
// ---------------------------------------------------------------------------

describe('getBlockTemplate — strength', () => {
  it('all days are lift', () => {
    const { weeklyPattern } = getBlockTemplate('strength', 5, ['run']);
    const allLift = weeklyPattern.every((d) => d.modality === 'lift');
    expect(allLift).toBe(true);
  });

  it('blockLengthWeeks === 12', () => {
    const { blockLengthWeeks } = getBlockTemplate('strength', 3, ['run']);
    expect(blockLengthWeeks).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// endurance
// ---------------------------------------------------------------------------

describe('getBlockTemplate — endurance', () => {
  it('has at least one non-lift (cardio) day for 3 days/week', () => {
    const { weeklyPattern } = getBlockTemplate('endurance', 3, ['run']);
    const cardio = weeklyPattern.filter((d) => d.modality !== 'lift');
    expect(cardio.length).toBeGreaterThan(0);
  });

  it('blockLengthWeeks === 12', () => {
    const { blockLengthWeeks } = getBlockTemplate('endurance', 3, ['run']);
    expect(blockLengthWeeks).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// fitness
// ---------------------------------------------------------------------------

describe('getBlockTemplate — fitness', () => {
  it('has both lift and cardio days (mixed) for 4 days/week', () => {
    const { weeklyPattern } = getBlockTemplate('fitness', 4, ['run']);
    const hasLift = weeklyPattern.some((d) => d.modality === 'lift');
    const hasCardio = weeklyPattern.some((d) => d.modality !== 'lift');
    expect(hasLift).toBe(true);
    expect(hasCardio).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// daysPerWeek edge cases
// ---------------------------------------------------------------------------

describe('getBlockTemplate — daysPerWeek edge cases', () => {
  it('daysPerWeek=1: weeklyPattern.length === 1', () => {
    for (const goal of GOALS) {
      const { weeklyPattern } = getBlockTemplate(goal, 1, ['run']);
      expect(weeklyPattern.length).toBe(1);
    }
  });

  it('daysPerWeek=7: weeklyPattern.length === 7', () => {
    for (const goal of GOALS) {
      const { weeklyPattern } = getBlockTemplate(goal, 7, ['run']);
      expect(weeklyPattern.length).toBe(7);
    }
  });
});

// ---------------------------------------------------------------------------
// Sport propagation
// ---------------------------------------------------------------------------

describe('getBlockTemplate — sport propagation', () => {
  it('when 1 sport provided, that sport appears in cardio days', () => {
    // endurance gives the clearest signal: mostly cardio days
    const { weeklyPattern } = getBlockTemplate('endurance', 5, ['swim']);
    const cardioDays = weeklyPattern.filter((d) => d.modality !== 'lift');
    const allUseSport = cardioDays.every((d) => d.sport === 'swim');
    expect(allUseSport).toBe(true);
  });

  it('cardio modality reflects the provided sport token', () => {
    const { weeklyPattern } = getBlockTemplate('fitness', 4, ['ride']);
    const cardioDays = weeklyPattern.filter((d) => d.modality !== 'lift');
    // Every cardio day should have modality 'ride' and sport 'ride'
    for (const day of cardioDays) {
      expect(day.modality).toBe('ride');
      expect(day.sport).toBe('ride');
    }
  });

  it('defaults to run when no sports provided', () => {
    const { weeklyPattern } = getBlockTemplate('endurance', 3, []);
    const cardioDays = weeklyPattern.filter((d) => d.modality !== 'lift');
    for (const day of cardioDays) {
      expect(day.sport).toBe('run');
      expect(day.modality).toBe('run');
    }
  });
});
