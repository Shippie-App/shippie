/**
 * Tests for buildCoachHero — the pure selector that unifies readiness,
 * adaptation, prescription, and session state into a single view-model for
 * the Today coach-led hero card.
 *
 * DESIGN RULES (TDD — write tests first, run red, then implement to green):
 *   - Pure inputs → pure outputs. No I/O, no React hooks.
 *   - Only selects / forwards existing deterministic strings. Never authors
 *     new training advice.
 */

import { describe, it, expect } from 'bun:test';
import { buildCoachHero } from './coach-hero.ts';
import type { CoachHeroInputs } from './coach-hero.ts';
import type { ReadinessResult } from '../utils/readiness.ts';
import type { AdaptationState } from '../state/lift-state.tsx';
import type { PlanDayPrescription } from '../engine/types.ts';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const BASE_READINESS: ReadinessResult = {
  score: 78,
  band: 'ready',
  headline: 'Feeling ready — run the session as written.',
  factors: [],
  loadAdvice: null,
  honest: true,
};

const PRIMED_READINESS: ReadinessResult = {
  score: 92,
  band: 'primed',
  headline: 'Readiness is primed — good day to push.',
  factors: [],
  loadAdvice: null,
  honest: true,
};

const CAUTION_READINESS: ReadinessResult = {
  score: 35,
  band: 'caution',
  headline: "Load's been climbing — hold or trim a set today.",
  factors: [],
  loadAdvice: null,
  honest: true,
};

const UNKNOWN_READINESS: ReadinessResult = {
  score: null,
  band: 'unknown',
  headline: 'No recovery signals yet — train to feel today.',
  factors: [],
  loadAdvice: null,
  honest: false,
};

const LIFT_PRESCRIPTION: PlanDayPrescription = {
  modality: 'lift',
  title: 'Lower body · Strength',
  detail: 'Squat +2.5 kg · RDL · Leg press',
  hardDay: true,
  isDeload: false,
  loadPct: 1,
  targetDurationS: 2700, // 45 min
  templateId: 'tmpl_lower_strength',
};

const ADAPTATION: AdaptationState = {
  result: {
    action: 'ease',
    reason: 'Your 7-day load is up 23% — I eased Friday\'s session to keep you building, not breaking.',
    headline: 'I eased today\'s session.',
    before: 'Threshold 2,000m',
    now: 'Easy 1,200m',
    why: {
      sevenDayLoadPct: 0.23,
      readiness: 62,
      deloadNote: null,
    },
  },
  // These are required by AdaptationState but not used by buildCoachHero
  adaptedPlan: {} as never,
  originalPlan: {} as never,
};

const BASE_INPUTS: CoachHeroInputs = {
  readiness: BASE_READINESS,
  adaptation: null,
  prescription: LIFT_PRESCRIPTION,
  isSessionActive: false,
  sessionMinimized: false,
  todaySessionCompleted: false,
  sessionLengthMinutes: 45,
};

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('buildCoachHero', () => {
  describe('headline', () => {
    it('uses readiness headline when no adaptation', () => {
      const vm = buildCoachHero(BASE_INPUTS);
      expect(vm.headline).toBe(BASE_READINESS.headline);
    });

    it('uses adaptation headline when adaptation is present', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, adaptation: ADAPTATION });
      expect(vm.headline).toBe("I eased today's session.");
    });

    it('falls back to adaptation reason when adaptation has no headline', () => {
      const adaptNoHeadline: AdaptationState = {
        ...ADAPTATION,
        result: { ...ADAPTATION.result, headline: undefined },
      };
      const vm = buildCoachHero({ ...BASE_INPUTS, adaptation: adaptNoHeadline });
      expect(vm.headline).toBe(ADAPTATION.result.reason);
    });
  });

  describe('readiness passthrough', () => {
    it('passes through band and score', () => {
      const vm = buildCoachHero(BASE_INPUTS);
      expect(vm.readinessBand).toBe('ready');
      expect(vm.readinessScore).toBe(78);
    });

    it('handles primed band', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, readiness: PRIMED_READINESS });
      expect(vm.readinessBand).toBe('primed');
      expect(vm.readinessScore).toBe(92);
    });

    it('handles caution band', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, readiness: CAUTION_READINESS });
      expect(vm.readinessBand).toBe('caution');
    });

    it('handles unknown band with null score', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, readiness: UNKNOWN_READINESS });
      expect(vm.readinessBand).toBe('unknown');
      expect(vm.readinessScore).toBeNull();
    });
  });

  describe('adaptation view-model', () => {
    it('is null when no adaptation', () => {
      const vm = buildCoachHero(BASE_INPUTS);
      expect(vm.adaptation).toBeNull();
    });

    it('is populated with adaptation fields when adaptation is present', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, adaptation: ADAPTATION });
      expect(vm.adaptation).not.toBeNull();
      expect(vm.adaptation!.headline).toBe("I eased today's session.");
      expect(vm.adaptation!.reason).toBe(ADAPTATION.result.reason);
      expect(vm.adaptation!.before).toBe('Threshold 2,000m');
      expect(vm.adaptation!.now).toBe('Easy 1,200m');
      expect(vm.adaptation!.why.sevenDayLoadPct).toBe(0.23);
    });
  });

  describe('prescription view-model', () => {
    it('is null when no prescription', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, prescription: null });
      expect(vm.prescription).toBeNull();
    });

    it('computes durationMin from targetDurationS when available', () => {
      const vm = buildCoachHero(BASE_INPUTS); // 2700s = 45 min
      expect(vm.prescription!.durationMin).toBe(45);
    });

    it('falls back to sessionLengthMinutes when targetDurationS is absent', () => {
      const prescNoTarget: PlanDayPrescription = {
        ...LIFT_PRESCRIPTION,
        targetDurationS: undefined,
      };
      const vm = buildCoachHero({ ...BASE_INPUTS, prescription: prescNoTarget, sessionLengthMinutes: 60 });
      expect(vm.prescription!.durationMin).toBe(60);
    });

    it('forwards title, detail, modality, templateId', () => {
      const vm = buildCoachHero(BASE_INPUTS);
      expect(vm.prescription!.title).toBe('Lower body · Strength');
      expect(vm.prescription!.detail).toBe('Squat +2.5 kg · RDL · Leg press');
      expect(vm.prescription!.modality).toBe('lift');
      expect(vm.prescription!.templateId).toBe('tmpl_lower_strength');
    });
  });

  describe('action', () => {
    it('is "continue" when session is active', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, isSessionActive: true });
      expect(vm.action.kind).toBe('continue');
      expect(vm.action.label).toBe('Continue session →');
    });

    it('is "completed" when today session completed', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, todaySessionCompleted: true });
      expect(vm.action.kind).toBe('completed');
      expect(vm.action.label).toBe('Session logged ✓');
    });

    it('is "start" when prescription exists and not completed/active', () => {
      const vm = buildCoachHero(BASE_INPUTS);
      expect(vm.action.kind).toBe('start');
      expect(vm.action.label).toContain('Start');
    });

    it('is "choose" when no prescription and not active/completed', () => {
      const vm = buildCoachHero({ ...BASE_INPUTS, prescription: null });
      expect(vm.action.kind).toBe('choose');
      expect(vm.action.label).toBe('Choose a session →');
    });

    it('isSessionActive takes priority over todaySessionCompleted', () => {
      const vm = buildCoachHero({
        ...BASE_INPUTS,
        isSessionActive: true,
        todaySessionCompleted: true,
      });
      expect(vm.action.kind).toBe('continue');
    });
  });
});
