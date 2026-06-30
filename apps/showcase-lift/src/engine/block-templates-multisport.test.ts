import { describe, it, expect } from 'bun:test';
import { getBlockTemplate } from './block-templates.ts';

/** Count days by whether they are lift or cardio. */
function split(pattern: { modality: string }[]) {
  const lift = pattern.filter((d) => d.modality === 'lift').length;
  const cardio = pattern.length - lift;
  return { lift, cardio, total: pattern.length };
}

describe('block-templates — multi-sport distribution', () => {
  it('muscle @ 5 days with cardio sports yields 3 lift + 2 cardio (Hypertrophy + base)', () => {
    const b = getBlockTemplate('muscle', 5, ['lift', 'run', 'swim', 'mobility']);
    const s = split(b.weeklyPattern);
    expect(s.total).toBe(5);
    expect(s.lift).toBe(3);
    expect(s.cardio).toBe(2);
    expect(b.name).toBe('Hypertrophy + base');
  });

  it('muscle with NO cardio sports stays pure lift (Hypertrophy block)', () => {
    const b = getBlockTemplate('muscle', 5, ['lift']);
    const s = split(b.weeklyPattern);
    expect(s.cardio).toBe(0);
    expect(s.lift).toBe(5);
    expect(b.name).toBe('Hypertrophy block');
  });

  it('rotates through the chosen cardio sports (run + swim both appear)', () => {
    const b = getBlockTemplate('muscle', 6, ['lift', 'run', 'swim']);
    const mods = new Set(b.weeklyPattern.map((d) => d.modality));
    expect(mods.has('run')).toBe(true);
    expect(mods.has('swim')).toBe(true);
    expect(mods.has('lift')).toBe(true);
  });

  it('never uses lift as a cardio modality (sports[0] bug regression)', () => {
    const b = getBlockTemplate('muscle', 5, ['lift', 'swim']);
    const cardio = b.weeklyPattern.filter((d) => d.modality !== 'lift');
    expect(cardio.length).toBeGreaterThan(0);
    expect(cardio.every((d) => d.modality === 'swim')).toBe(true);
  });

  it('endurance is cardio-led with a single lift day', () => {
    const b = getBlockTemplate('endurance', 5, ['lift', 'run', 'swim']);
    const s = split(b.weeklyPattern);
    expect(s.total).toBe(5);
    expect(s.lift).toBe(1);
    expect(s.cardio).toBe(4);
  });

  it('cardio base is mostly easy (polarized) for muscle', () => {
    const b = getBlockTemplate('muscle', 6, ['lift', 'run', 'swim']);
    const cardio = b.weeklyPattern.filter((d) => d.modality !== 'lift');
    expect(cardio.every((d) => d.intensity === 'easy')).toBe(true);
  });

  it('every goal honors daysPerWeek exactly (1..7)', () => {
    for (const goal of ['muscle', 'strength', 'endurance', 'fitness'] as const) {
      for (let d = 1; d <= 7; d++) {
        const b = getBlockTemplate(goal, d, ['lift', 'run', 'swim']);
        expect(b.weeklyPattern.length).toBe(d);
      }
    }
  });

  it('strength stays lift-dominant (base only at high frequency)', () => {
    const b3 = getBlockTemplate('strength', 4, ['lift', 'run']);
    expect(split(b3.weeklyPattern).cardio).toBe(0);
    const b6 = getBlockTemplate('strength', 6, ['lift', 'run']);
    expect(split(b6.weeklyPattern).cardio).toBe(1);
  });
});
