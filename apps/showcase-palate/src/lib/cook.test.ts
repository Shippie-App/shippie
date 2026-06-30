import { describe, test, expect } from 'bun:test';
import { buildCookPlan } from './cook.ts';
import type { Cook } from './types.ts';

const cook: Cook = {
  id: 'c1',
  name: 'roast night',
  workflowId: 'wf1',
  timers: [
    { label: 'chicken', duration_s: 4800, context: 'oven' },
    { label: 'potatoes', duration_s: 2700 },
  ],
  probeTargetC: 74,
  probeCut: 'Chicken breast',
  formulaId: 'f1',
  loaves: 2,
  created_at: 0,
};

describe('buildCookPlan', () => {
  test('returns the timers, probe, glance and scale mutations a cook implies', () => {
    const plan = buildCookPlan(cook);
    expect(plan.timers.map((t) => t.label)).toEqual(['chicken', 'potatoes']);
    expect(plan.probe).toEqual({ targetC: 74, cut: 'Chicken breast' });
    expect(plan.glance).toEqual({ workflowId: 'wf1', stepIndex: 0 });
    expect(plan.scale).toEqual({ formulaId: 'f1', loaves: 2 });
  });

  test('omits sections the cook does not define', () => {
    const plan = buildCookPlan({ ...cook, probeTargetC: undefined, formulaId: undefined });
    expect(plan.probe).toBeNull();
    expect(plan.scale).toBeNull();
    expect(plan.timers.length).toBe(2);
  });
});
