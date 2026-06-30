import { describe, expect, it } from 'vitest';
import {
  aggregateH2H,
  calibrationFor,
  moodSignature,
  reactionCurve,
  withSampleCaveat,
} from './lore';
import type { LoreEntry, MatchEvent, Mood } from './types';

// ── Synthetic lore fixture builder ────────────────────────────────────────────
// A compact, valid LoreEntry so the math is exercised against captured-shaped
// data without leaning on any shipped seed (which is empty by design, §1.4).

const evenMoods = (): Record<Mood, number> => ({ buzzing: 25, relieved: 25, anxious: 25, frustrated: 25 });

function loreEntry(over: Partial<LoreEntry> & { matchId: string; opponent: string }): LoreEntry {
  const score = over.result?.score ?? { home: 2, away: 0 };
  return {
    matchId: over.matchId,
    kind: 'match-lore',
    playedAt: '2026-09-20T13:00:00Z',
    opponent: over.opponent,
    opponentShort: over.opponentShort ?? over.opponent.slice(0, 3).toUpperCase(),
    venue: over.venue ?? 'H',
    comp: over.comp ?? 'Premier League',
    result: over.result ?? { score, r: 'W', events: [] },
    prediction: over.prediction ?? {
      counts: { W: 80, D: 15, L: 5 },
      total: 100,
      called: 'W',
      correct: true,
      confidence: 80,
    },
    moodArc: over.moodArc ?? {
      samples: [
        { t: 'pre', avg: 7, moods: { buzzing: 60, relieved: 5, anxious: 30, frustrated: 5 }, n: 100 },
        { t: 'ft', avg: 8, moods: { buzzing: 70, relieved: 10, anxious: 15, frustrated: 5 }, n: 200 },
      ],
      final: { avg: 8, dominant: 'buzzing', n: 200 },
    },
    standoutTakes: over.standoutTakes ?? [{ id: 't1', handle: 'NorthBanker', text: 'What a game.', up: 100 }],
    summary: over.summary ?? 'A win.',
    takeCount: over.takeCount ?? 50,
    illustrative: over.illustrative,
    verification: over.verification ?? {
      status: 'verified',
      contentHash: 'fnv1a:test',
      rolledAt: '2026-09-20T15:05:00Z',
      checks: [],
    },
  };
}

const goal = (min: number, ours: boolean, type: MatchEvent['type'] = 'goal'): MatchEvent => ({ min, type, ours });

describe('withSampleCaveat — the universal honesty gate (§6.4)', () => {
  it('n===0 → no data (null value)', () => {
    expect(withSampleCaveat(73, 0)).toEqual({ value: null, n: 0, caveat: 'none' });
  });
  it('1≤n<3 → raw fraction, never a bare percent', () => {
    const m = withSampleCaveat(75, 2, '3 of 4');
    expect(m.caveat).toBe('raw');
    expect(m.fraction).toBe('3 of 4');
  });
  it('n≥3 → the percent is allowed', () => {
    expect(withSampleCaveat(73, 8).caveat).toBe('ok');
  });
});

describe('calibrationFor — prediction calibration (§6.1)', () => {
  it('is null with no entries', () => {
    expect(calibrationFor([], 'Spurs')).toEqual({ value: null, n: 0, caveat: 'none' });
  });
  it('counts only entries with a non-null called, against correct', () => {
    const entries = [
      loreEntry({ matchId: 'a', opponent: 'Spurs', prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: true, confidence: 80 } }),
      loreEntry({ matchId: 'b', opponent: 'Spurs', prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: false, confidence: 80 } }),
      loreEntry({ matchId: 'c', opponent: 'Spurs', prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: true, confidence: 80 } }),
    ];
    const cal = calibrationFor(entries, 'Spurs');
    expect(cal.value).toBe(67); // 2 of 3
    expect(cal.caveat).toBe('ok');
    expect(cal.n).toBe(3);
  });
  it('n<3 carries a raw fraction, never a trend', () => {
    const entries = [
      loreEntry({ matchId: 'a', opponent: 'City', prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: true, confidence: 80 } }),
    ];
    const cal = calibrationFor(entries, 'City');
    expect(cal.caveat).toBe('raw');
    expect(cal.fraction).toBe('1 of 1');
  });
  it('excludes illustrative entries', () => {
    const entries = [
      loreEntry({ matchId: 'real', opponent: 'Spurs', prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: true, confidence: 80 } }),
      loreEntry({ matchId: 'demo', opponent: 'Spurs', illustrative: true, prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: false, confidence: 80 } }),
    ];
    const cal = calibrationFor(entries, 'Spurs');
    expect(cal.n).toBe(1); // demo excluded
    expect(cal.value).toBe(100);
  });
});

describe('moodSignature — dominant final mood per venue (§6.2)', () => {
  it('suppresses a venue with no entries', () => {
    const sig = moodSignature([loreEntry({ matchId: 'a', opponent: 'Spurs', venue: 'H' })], 'Spurs');
    expect(sig.home.mood).toBe('buzzing');
    expect(sig.away).toEqual({ mood: null, share: null, n: 0 });
  });
  it('weights by sample size (the bigger crowd dominates)', () => {
    const entries = [
      // A huge, anxious away night (n 1000).
      loreEntry({
        matchId: 'a', opponent: 'City', venue: 'A',
        moodArc: {
          samples: [{ t: 'ft', avg: 4, moods: { buzzing: 5, relieved: 5, anxious: 85, frustrated: 5 }, n: 1000 }],
          final: { avg: 4, dominant: 'anxious', n: 1000 },
        },
      }),
      // A tiny, buzzing away night (n 10) — should not swing the signature.
      loreEntry({
        matchId: 'b', opponent: 'City', venue: 'A',
        moodArc: {
          samples: [{ t: 'ft', avg: 8, moods: { buzzing: 90, relieved: 5, anxious: 5, frustrated: 0 }, n: 10 }],
          final: { avg: 8, dominant: 'buzzing', n: 10 },
        },
      }),
    ];
    const sig = moodSignature(entries, 'City');
    expect(sig.away.mood).toBe('anxious'); // the 1000-fan trip dominates
  });
});

describe('reactionCurve — mood after conceding first (§6.3)', () => {
  it('is gated OFF when no entry has events (manual mode)', () => {
    const r = reactionCurve([loreEntry({ matchId: 'a', opponent: 'Spurs' })], 'Spurs');
    expect(r.metric.caveat).toBe('off');
    expect(r.metric.value).toBeNull();
  });
  it('computes recovery rate over conceded-first games', () => {
    const entries = [
      // Conceded first (opp scored min 10), recovered to a win.
      loreEntry({
        matchId: 'a', opponent: 'Spurs',
        result: { score: { home: 2, away: 1 }, r: 'W', events: [goal(10, false), goal(30, true), goal(80, true)] },
        moodArc: {
          samples: [
            { t: 'pre', avg: 7, moods: evenMoods(), n: 100 },
            { t: 'ht', avg: 5, moods: { buzzing: 5, relieved: 5, anxious: 80, frustrated: 10 }, n: 150 },
            { t: 'ft', avg: 8, moods: { buzzing: 70, relieved: 20, anxious: 5, frustrated: 5 }, n: 300 },
          ],
          final: { avg: 8, dominant: 'buzzing', n: 300 },
        },
      }),
      // Conceded first, lost (no recovery).
      loreEntry({
        matchId: 'b', opponent: 'Spurs',
        result: { score: { home: 0, away: 2 }, r: 'L', events: [goal(20, false), goal(60, false)] },
        moodArc: {
          samples: [
            { t: 'pre', avg: 7, moods: evenMoods(), n: 100 },
            { t: 'ht', avg: 4, moods: { buzzing: 0, relieved: 0, anxious: 60, frustrated: 40 }, n: 150 },
            { t: 'ft', avg: 3, moods: { buzzing: 0, relieved: 0, anxious: 30, frustrated: 70 }, n: 300 },
          ],
          final: { avg: 3, dominant: 'frustrated', n: 300 },
        },
      }),
      // Scored first — not a conceded-first game, ignored.
      loreEntry({ matchId: 'c', opponent: 'Spurs', result: { score: { home: 3, away: 0 }, r: 'W', events: [goal(5, true)] } }),
    ];
    const r = reactionCurve(entries, 'Spurs');
    expect(r.conceded).toBe(2);
    expect(r.recovered).toBe(1); // only 'a' recovered
    expect(r.metric.value).toBe(50);
    expect(r.metric.caveat).toBe('raw'); // n<3 → raw fraction
    expect(r.metric.fraction).toBe('1 of 2');
    // Dominant mood after concession: 'a' → ht anxious, 'b' → ht anxious.
    expect(r.mood).toBe('anxious');
  });
  it('treats a first own-goal by us as conceding', () => {
    const entries = [
      loreEntry({
        matchId: 'og', opponent: 'Spurs',
        result: { score: { home: 0, away: 1 }, r: 'L', events: [goal(15, true, 'own-goal')] },
      }),
    ];
    const r = reactionCurve(entries, 'Spurs');
    expect(r.conceded).toBe(1);
  });
});

describe('aggregateH2H — the full emotional H2H (§1.3)', () => {
  it('folds the record and excludes illustrative entries', () => {
    const entries = [
      loreEntry({ matchId: 'a', opponent: 'Spurs', result: { score: { home: 4, away: 1 }, r: 'W', events: [] } }),
      loreEntry({ matchId: 'b', opponent: 'Spurs', venue: 'A', result: { score: { home: 1, away: 1 }, r: 'D', events: [] } }),
      loreEntry({ matchId: 'demo', opponent: 'Spurs', illustrative: true, result: { score: { home: 0, away: 3 }, r: 'L', events: [] } }),
    ];
    const h = aggregateH2H(entries, 'Spurs');
    expect(h.n).toBe(2); // demo excluded
    expect(h.record).toEqual({ w: 1, d: 1, l: 0 });
  });
  it('is empty and honest for an unseen opponent', () => {
    const h = aggregateH2H([], 'Brentford');
    expect(h.n).toBe(0);
    expect(h.record).toEqual({ w: 0, d: 0, l: 0 });
    expect(h.calibration.value).toBeNull();
    expect(h.mood.home.mood).toBeNull();
    expect(h.reaction.metric.caveat).toBe('off');
  });
});
