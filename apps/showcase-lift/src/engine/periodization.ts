import type { BlockDescriptor } from './block-templates.ts';

interface WeekPeriodization {
  weekIndex: number;
  load_pct: number;
  isDeload: boolean;
  label: string;
}

/**
 * Builds a deterministic periodization schedule for the given block.
 *
 * Pattern repeats every 4 weeks:
 *   Cycle 1 (weeks 1–4):  65% Build → 75% Build → 85% Peak → 60% Deload
 *   Cycle 2+ (weeks 5–8): 70% Build → 80% Build → 90% Peak → 60% Deload
 *
 * Week indices are 0-based internally; the "week 4" deload rule means
 * weeks whose (weekIndex + 1) is a multiple of 4.
 */
export function buildPeriodization(descriptor: BlockDescriptor): WeekPeriodization[] {
  const { blockLengthWeeks } = descriptor;
  const result: WeekPeriodization[] = [];

  // Cycle label sequence: Build, Build, Peak, Deload
  const labels = ['Build', 'Build', 'Peak', 'Deload'] as const;

  // Cycle 1 ramp values (positions 0,1,2 within the 4-week block)
  const cycle1Ramp = [65, 75, 85];
  // Cycle 2+ ramp values
  const cycle2Ramp = [70, 80, 90];
  const deloadPct = 60;

  for (let i = 0; i < blockLengthWeeks; i++) {
    const posInCycle = i % 4; // 0, 1, 2, 3
    const cycleNumber = Math.floor(i / 4); // 0-based cycle index
    const isDeload = posInCycle === 3;
    const label = labels[posInCycle];

    let load_pct: number;
    if (isDeload) {
      load_pct = deloadPct;
    } else {
      const ramp = cycleNumber === 0 ? cycle1Ramp : cycle2Ramp;
      load_pct = ramp[posInCycle] ?? deloadPct;
    }

    const weekLabel: string = label ?? 'Build';

    result.push({
      weekIndex: i,
      load_pct,
      isDeload,
      label: weekLabel,
    });
  }

  return result;
}
