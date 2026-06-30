import type { Cook, CookTimerTemplate } from './types.ts';

export interface CookPlan {
  timers: CookTimerTemplate[];
  probe: { targetC: number; cut?: string } | null;
  glance: { workflowId: string; stepIndex: number } | null;
  scale: { formulaId: string; loaves: number } | null;
}

export function buildCookPlan(cook: Cook): CookPlan {
  return {
    timers: cook.timers ?? [],
    probe: cook.probeTargetC != null ? { targetC: cook.probeTargetC, cut: cook.probeCut } : null,
    glance: cook.workflowId ? { workflowId: cook.workflowId, stepIndex: 0 } : null,
    scale: cook.formulaId ? { formulaId: cook.formulaId, loaves: cook.loaves ?? 1 } : null,
  };
}
