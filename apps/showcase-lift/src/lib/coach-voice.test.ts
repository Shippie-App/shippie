/**
 * Tests for the coach-voice family.
 *
 * KEY ASSERTIONS:
 *   - Outputs NEVER contain health-data words ('sleep', 'cycle', 'nutrition',
 *     'medical', 'AI', 'algorithm', 'caffeine').
 *   - Each builder handles empty/null signals gracefully.
 *   - Band words are passed through — raw numbers/details never leak.
 */

import { describe, expect, it } from 'bun:test';
import {
  buildMorningBrief,
  buildNightlyRecap,
  buildZoneCue,
  buildSetCue,
  type MorningBriefSignals,
  type WeekStats,
  type ZoneCueSignals,
  type SetCueSignals,
} from './coach-voice.ts';

// ─── No-health-leak word list ────────────────────────────────────────────────

// Words that must NEVER appear as standalone tokens in any coach output.
// 'AI' is checked as a whole word only (not a substring like "train").
const FORBIDDEN_WORDS = ['sleep', 'cycle', 'nutrition', 'medical', 'algorithm', 'caffeine'];
// Separate whole-word check for 'AI' (case-insensitive, not a substring)
const FORBIDDEN_WHOLE_WORDS = ['AI'];

function assertNoHealthLeak(text: string | null) {
  if (!text) return;
  for (const word of FORBIDDEN_WORDS) {
    expect(text.toLowerCase()).not.toContain(word.toLowerCase());
  }
  for (const word of FORBIDDEN_WHOLE_WORDS) {
    // Whole-word check: must not appear surrounded by word chars
    const pattern = new RegExp(`\\b${word}\\b`, 'i');
    expect(pattern.test(text)).toBe(false);
  }
}

// ─── buildMorningBrief ───────────────────────────────────────────────────────

describe('buildMorningBrief', () => {
  it('primed + lift session + balanced week', () => {
    const signals: MorningBriefSignals = {
      readinessBand: 'primed',
      todayModality: 'lift',
      todayTitle: 'Lower body · Strength',
      sessionsDone: 1,
      sessionsPlanned: 3,
      isDeloadWeek: false,
      loadBalanced: true,
    };
    const brief = buildMorningBrief(signals);
    expect(brief).toBeTruthy();
    expect(brief.toLowerCase()).toContain('primed');
    expect(brief).toContain('Lower body · Strength');
    assertNoHealthLeak(brief);
  });

  it('ready + run session', () => {
    const signals: MorningBriefSignals = {
      readinessBand: 'ready',
      todayModality: 'run',
      todayTitle: 'Easy run',
      sessionsDone: 2,
      sessionsPlanned: 4,
      isDeloadWeek: false,
      loadBalanced: true,
    };
    const brief = buildMorningBrief(signals);
    expect(brief.toLowerCase()).toContain('ready');
    expect(brief).toContain('Easy run');
    assertNoHealthLeak(brief);
  });

  it('caution + no session', () => {
    const signals: MorningBriefSignals = {
      readinessBand: 'caution',
      todayModality: null,
      todayTitle: null,
      sessionsDone: 0,
      sessionsPlanned: 3,
      isDeloadWeek: false,
      loadBalanced: false,
    };
    const brief = buildMorningBrief(signals);
    expect(brief.toLowerCase()).toContain('recover');
    assertNoHealthLeak(brief);
  });

  it('hold + deload week', () => {
    const signals: MorningBriefSignals = {
      readinessBand: 'hold',
      todayModality: 'lift',
      todayTitle: 'Deload upper',
      sessionsDone: 1,
      sessionsPlanned: 3,
      isDeloadWeek: true,
      loadBalanced: true,
    };
    const brief = buildMorningBrief(signals);
    expect(brief.toLowerCase()).toContain('deload');
    assertNoHealthLeak(brief);
  });

  it('unknown readiness fallback', () => {
    const signals: MorningBriefSignals = {
      readinessBand: 'unknown',
      todayModality: 'mobility',
      todayTitle: 'Mobility',
      sessionsDone: 0,
      sessionsPlanned: 2,
      isDeloadWeek: false,
      loadBalanced: true,
    };
    const brief = buildMorningBrief(signals);
    expect(brief).toBeTruthy();
    assertNoHealthLeak(brief);
  });

  it('null readiness + null session — fully graceful', () => {
    const signals: MorningBriefSignals = {
      readinessBand: null,
      todayModality: null,
      todayTitle: null,
      sessionsDone: 0,
      sessionsPlanned: 0,
      isDeloadWeek: false,
      loadBalanced: false,
    };
    const brief = buildMorningBrief(signals);
    expect(brief).toBeTruthy();
    assertNoHealthLeak(brief);
  });

  it('all sessions done this week', () => {
    const signals: MorningBriefSignals = {
      readinessBand: 'ready',
      todayModality: null,
      todayTitle: null,
      sessionsDone: 3,
      sessionsPlanned: 3,
      isDeloadWeek: false,
      loadBalanced: true,
    };
    const brief = buildMorningBrief(signals);
    expect(brief.toLowerCase()).toContain('done');
    assertNoHealthLeak(brief);
  });
});

// ─── buildNightlyRecap ───────────────────────────────────────────────────────

describe('buildNightlyRecap', () => {
  it('2 of 3 done, load clean', () => {
    const stats: WeekStats = {
      sessionsDone: 2,
      sessionsPlanned: 3,
      loadClean: true,
      kgMoved: 7240,
      kmCardio: 15.2,
      hasRecoveryDebt: false,
    };
    const recap = buildNightlyRecap(stats);
    expect(recap).toContain('2');
    // Contains either the remaining count or reference to sessions
    expect(recap.toLowerCase()).toMatch(/session|done|go/);
    expect(recap.toLowerCase()).toContain('clean');
    assertNoHealthLeak(recap);
  });

  it('0 sessions — honest no-data state', () => {
    const stats: WeekStats = {
      sessionsDone: 0,
      sessionsPlanned: 3,
      loadClean: true,
      kgMoved: 0,
      kmCardio: 0,
      hasRecoveryDebt: false,
    };
    const recap = buildNightlyRecap(stats);
    expect(recap.toLowerCase()).toContain('no sessions');
    assertNoHealthLeak(recap);
  });

  it('recovery debt signals elevated load, no health detail', () => {
    const stats: WeekStats = {
      sessionsDone: 3,
      sessionsPlanned: 3,
      loadClean: false,
      kgMoved: 12000,
      kmCardio: 20,
      hasRecoveryDebt: true,
    };
    const recap = buildNightlyRecap(stats);
    expect(recap.toLowerCase()).toContain('elevat');
    assertNoHealthLeak(recap);
  });

  it('all sessions done, clean load', () => {
    const stats: WeekStats = {
      sessionsDone: 3,
      sessionsPlanned: 3,
      loadClean: true,
      kgMoved: 7240,
      kmCardio: 15,
      hasRecoveryDebt: false,
    };
    const recap = buildNightlyRecap(stats);
    expect(recap.toLowerCase()).toContain('done');
    assertNoHealthLeak(recap);
  });

  it('1 session done phrasing', () => {
    const stats: WeekStats = {
      sessionsDone: 1,
      sessionsPlanned: 4,
      loadClean: true,
      kgMoved: 2000,
      kmCardio: 0,
      hasRecoveryDebt: false,
    };
    const recap = buildNightlyRecap(stats);
    expect(recap.toLowerCase()).toContain('one session');
    assertNoHealthLeak(recap);
  });
});

// ─── buildZoneCue ────────────────────────────────────────────────────────────

describe('buildZoneCue', () => {
  it('returns null when already on target zone', () => {
    const signals: ZoneCueSignals = { zone: 2, targetZone: 2 };
    expect(buildZoneCue(signals)).toBeNull();
  });

  it('zone above target by 1', () => {
    const signals: ZoneCueSignals = { zone: 3, targetZone: 2 };
    const cue = buildZoneCue(signals);
    expect(cue).toBeTruthy();
    expect(cue!.toLowerCase()).toMatch(/ease|back/);
    assertNoHealthLeak(cue);
  });

  it('zone above target by 2+', () => {
    const signals: ZoneCueSignals = { zone: 5, targetZone: 2 };
    const cue = buildZoneCue(signals);
    expect(cue!.toLowerCase()).toMatch(/back off|conversation/);
    assertNoHealthLeak(cue);
  });

  it('zone below target by 1', () => {
    const signals: ZoneCueSignals = { zone: 2, targetZone: 3 };
    const cue = buildZoneCue(signals);
    expect(cue).toBeTruthy();
    expect(cue!.toLowerCase()).toMatch(/nudge|below/);
    assertNoHealthLeak(cue);
  });

  it('zone below target by 2+', () => {
    const signals: ZoneCueSignals = { zone: 1, targetZone: 4 };
    const cue = buildZoneCue(signals);
    expect(cue!.toLowerCase()).toMatch(/push|zone/);
    assertNoHealthLeak(cue);
  });
});

// ─── buildSetCue ─────────────────────────────────────────────────────────────

describe('buildSetCue', () => {
  it('clean reps at target — affirming cue', () => {
    const signals: SetCueSignals = {
      exerciseName: 'Squat',
      repsLogged: 5,
      targetReps: 5,
      weight: 100,
      unit: 'kg',
      cleanReps: true,
    };
    const cue = buildSetCue(signals);
    expect(cue).toContain('Squat');
    expect(cue).toContain('100kg');
    assertNoHealthLeak(cue);
  });

  it('missed reps — conservative hold cue', () => {
    const signals: SetCueSignals = {
      exerciseName: 'Bench press',
      repsLogged: 3,
      targetReps: 5,
      weight: 80,
      unit: 'kg',
      cleanReps: false,
    };
    const cue = buildSetCue(signals);
    expect(cue).toContain('3');
    expect(cue).toContain('5');
    assertNoHealthLeak(cue);
  });

  it('hit reps but form flag — form check cue', () => {
    const signals: SetCueSignals = {
      exerciseName: 'Deadlift',
      repsLogged: 5,
      targetReps: 5,
      weight: 140,
      unit: 'kg',
      cleanReps: false,
    };
    const cue = buildSetCue(signals);
    expect(cue.toLowerCase()).toContain('form');
    assertNoHealthLeak(cue);
  });

  it('clean reps below target — patient cue', () => {
    const signals: SetCueSignals = {
      exerciseName: 'Pull-up',
      repsLogged: 4,
      targetReps: 6,
      weight: 0,
      unit: 'kg',
      cleanReps: true,
    };
    const cue = buildSetCue(signals);
    expect(cue.toLowerCase()).toContain('patient');
    assertNoHealthLeak(cue);
  });
});

// ─── Cross-builder: no forbidden words leak in any scenario ─────────────────

describe('no-health-leak contract across all builders', () => {
  it('buildMorningBrief never leaks for any band', () => {
    const bands = ['primed', 'ready', 'hold', 'caution', 'unknown', null] as const;
    for (const band of bands) {
      const out = buildMorningBrief({
        readinessBand: band,
        todayModality: 'lift',
        todayTitle: 'Session',
        sessionsDone: 1,
        sessionsPlanned: 3,
        isDeloadWeek: false,
        loadBalanced: true,
      });
      assertNoHealthLeak(out);
    }
  });

  it('buildNightlyRecap never leaks', () => {
    const out = buildNightlyRecap({ sessionsDone: 2, sessionsPlanned: 3, loadClean: true, kgMoved: 7000, kmCardio: 15, hasRecoveryDebt: false });
    assertNoHealthLeak(out);
  });

  it('buildZoneCue never leaks', () => {
    assertNoHealthLeak(buildZoneCue({ zone: 3, targetZone: 2 }));
    assertNoHealthLeak(buildZoneCue({ zone: 1, targetZone: 4 }));
    assertNoHealthLeak(buildZoneCue({ zone: 2, targetZone: 2 }));
  });

  it('buildSetCue never leaks', () => {
    const out = buildSetCue({ exerciseName: 'Squat', repsLogged: 5, targetReps: 5, weight: 100, unit: 'kg', cleanReps: true });
    assertNoHealthLeak(out);
  });
});
