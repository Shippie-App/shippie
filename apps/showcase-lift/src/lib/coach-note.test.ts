import { describe, expect, it } from 'bun:test';
import { buildCoachNote } from './coach-note.ts';
import type { CoachSignals } from './coach-note.ts';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SCHEME = { sets: 5, reps: 5, weight: 100, unit: 'kg' } as const;

const PROGRESSION_ADVANCE = {
  action: 'advance' as const,
  nextWeight: 102.5,
  reason: 'Hit 5×5 at 100 — add 2.5.',
};

const PROGRESSION_HOLD = {
  action: 'hold' as const,
  nextWeight: 100,
  reason: 'Repeat 100 until all 5×5 are clean.',
};

const PROGRESSION_DELOAD = {
  action: 'deload' as const,
  nextWeight: 90,
  reason: 'Stalled 3 sessions. Deload to 90% and build back.',
};

const PROGRESSION_REPEAT = {
  action: 'repeat' as const,
  nextWeight: 100,
  reason: '12 days off — repeat last weight.',
};

// ---------------------------------------------------------------------------
// Caution path
// ---------------------------------------------------------------------------

describe('caution path', () => {
  it('returns caution tone when recommendDeload is true', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_HOLD,
      readinessBand: 'ready',
      loadBand: 'productive',
      recommendDeload: true,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('caution');
    expect(note.read).toContain('hold or trim');
  });

  it('returns caution tone when loadBand is overreaching', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'ready',
      loadBand: 'overreaching',
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('caution');
    expect(note.read).toBeTruthy();
  });

  it('returns caution tone when readinessBand is caution', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_HOLD,
      readinessBand: 'caution',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('caution');
  });

  it('includes a next-set line when lastScheme is present on caution', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_HOLD,
      readinessBand: 'caution',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.nextSet).not.toBeNull();
    expect(note.nextSet).toContain('100kg');
  });

  it('nextSet is null on caution when no lastScheme', () => {
    const signals: CoachSignals = {
      progression: null,
      readinessBand: 'caution',
      loadBand: null,
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('caution');
    expect(note.nextSet).toBeNull();
  });

  it('deload flag takes priority over primed readiness', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'primed',
      loadBand: 'productive',
      recommendDeload: true,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('caution');
  });
});

// ---------------------------------------------------------------------------
// Go path
// ---------------------------------------------------------------------------

describe('go path', () => {
  it('returns go tone when primed and progression is advance', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'primed',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('go');
    expect(note.read).toContain('primed');
  });

  it('returns go tone when ready and progression is advance', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'ready',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('go');
  });

  it('includes a next-set line with the new weight when lastScheme is present', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'primed',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.nextSet).not.toBeNull();
    expect(note.nextSet).toContain('102.5kg');
  });

  it('nextSet is null on go path without lastScheme', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'primed',
      loadBand: 'productive',
      recommendDeload: false,
      // lastScheme intentionally omitted
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('go');
    expect(note.nextSet).toBeNull();
  });

  it('does NOT return go when readiness is hold even if progression is advance', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'hold',
      loadBand: 'productive',
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).not.toBe('go');
  });
});

// ---------------------------------------------------------------------------
// Steady / mixed paths
// ---------------------------------------------------------------------------

describe('steady paths', () => {
  it('returns steady for hold progression with ready readiness', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_HOLD,
      readinessBand: 'ready',
      loadBand: 'productive',
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('steady');
  });

  it('returns steady for deload progression action (not the flag)', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_DELOAD,
      readinessBand: 'ready',
      loadBand: 'productive',
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('steady');
    expect(note.read).toContain('Consolidation');
  });

  it('returns steady for repeat progression action', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_REPEAT,
      readinessBand: 'ready',
      loadBand: 'productive',
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('steady');
    expect(note.read).toContain('clean reps');
  });

  it('returns steady when only loadBand is available', () => {
    const signals: CoachSignals = {
      progression: null,
      readinessBand: null,
      loadBand: 'maintaining',
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('steady');
  });

  it('includes nextSet on steady path when lastScheme + progression nextWeight exist', () => {
    const signals: CoachSignals = {
      progression: PROGRESSION_HOLD,
      readinessBand: 'ready',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    };
    const note = buildCoachNote(signals);
    expect(note.nextSet).not.toBeNull();
    expect(note.nextSet).toContain('100kg');
  });
});

// ---------------------------------------------------------------------------
// Unknown / honest fallback
// ---------------------------------------------------------------------------

describe('honest unknown fallback', () => {
  it('returns steady + honest message when all signals are null', () => {
    const signals: CoachSignals = {
      progression: null,
      readinessBand: null,
      loadBand: null,
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('steady');
    expect(note.nextSet).toBeNull();
    expect(note.read).toContain('log a set');
  });

  it('returns steady + honest message when readiness is unknown and no progression', () => {
    const signals: CoachSignals = {
      progression: null,
      readinessBand: 'unknown',
      loadBand: null,
      recommendDeload: false,
    };
    const note = buildCoachNote(signals);
    expect(note.tone).toBe('steady');
    expect(note.read).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Brand / safety guardrails
// ---------------------------------------------------------------------------

describe('brand and safety guardrails', () => {
  const FORBIDDEN = ['sleep', 'cycle', 'medical', 'AI', 'nutrition', 'caffeine', 'calories'];

  const TEST_CASES: CoachSignals[] = [
    {
      progression: PROGRESSION_ADVANCE,
      readinessBand: 'primed',
      loadBand: 'productive',
      recommendDeload: false,
      lastScheme: SCHEME,
    },
    {
      progression: PROGRESSION_HOLD,
      readinessBand: 'caution',
      loadBand: 'overreaching',
      recommendDeload: true,
      lastScheme: SCHEME,
    },
    {
      progression: null,
      readinessBand: null,
      loadBand: null,
      recommendDeload: false,
    },
    {
      progression: PROGRESSION_DELOAD,
      readinessBand: 'hold',
      loadBand: 'maintaining',
      recommendDeload: false,
    },
    {
      progression: PROGRESSION_REPEAT,
      readinessBand: 'ready',
      loadBand: 'detraining',
      recommendDeload: false,
    },
  ];

  for (const word of FORBIDDEN) {
    it(`never includes the word "${word}" in any output`, () => {
      for (const signals of TEST_CASES) {
        const note = buildCoachNote(signals);
        const combined = [note.read, note.nextSet ?? ''].join(' ').toLowerCase();
        expect(combined).not.toContain(word.toLowerCase());
      }
    });
  }

  it('read and nextSet are gym-glanceable (both under 120 chars)', () => {
    for (const signals of TEST_CASES) {
      const note = buildCoachNote(signals);
      expect(note.read.length).toBeLessThanOrEqual(120);
      if (note.nextSet !== null) {
        expect(note.nextSet.length).toBeLessThanOrEqual(120);
      }
    }
  });

  it('tone is always one of go | steady | caution', () => {
    for (const signals of TEST_CASES) {
      const note = buildCoachNote(signals);
      expect(['go', 'steady', 'caution']).toContain(note.tone);
    }
  });
});
