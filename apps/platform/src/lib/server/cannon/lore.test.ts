import { describe, expect, it } from 'vitest';
import { codexContentHash } from '../feeds/codex-hash';
import {
  buildLoreEntry,
  buildSummary,
  deriveResultLetter,
  type BuildLoreInputs,
  type LoreEntry,
} from './lore';

function inputs(over: Partial<BuildLoreInputs> = {}): BuildLoreInputs {
  return {
    matchId: 'pl-tot-2026-09-20',
    playedAt: '2026-09-20T13:00:00Z',
    opponent: 'Spurs',
    opponentShort: 'TOT',
    venue: 'H',
    comp: 'Premier League',
    score: { home: 4, away: 1 },
    events: [],
    predictionCounts: { W: 812, D: 190, L: 64 },
    arc: [
      { t: 'pre', avg: 7.1, moods: { buzzing: 30, relieved: 8, anxious: 59, frustrated: 3 }, n: 240 },
      { t: 'ht', avg: 6.4, moods: { buzzing: 20, relieved: 10, anxious: 60, frustrated: 10 }, n: 410 },
      { t: 'ft', avg: 8.2, moods: { buzzing: 80, relieved: 12, anxious: 5, frustrated: 3 }, n: 1204 },
    ],
    finalGauge: { avg: 8.2, n: 1204 },
    standoutTakes: [{ id: 's1', handle: 'ClockEndCyrus', text: 'What a derby', up: 312 }],
    takeCount: 487,
    rolledAt: '2026-09-20T15:05:00Z',
    ...over,
  };
}

describe('deriveResultLetter', () => {
  it('home win/loss/draw', () => {
    expect(deriveResultLetter('H', { home: 4, away: 1 })).toBe('W');
    expect(deriveResultLetter('H', { home: 0, away: 2 })).toBe('L');
    expect(deriveResultLetter('H', { home: 1, away: 1 })).toBe('D');
  });
  it('away flips the perspective (Arsenal is the away side)', () => {
    expect(deriveResultLetter('A', { home: 1, away: 3 })).toBe('W');
    expect(deriveResultLetter('A', { home: 2, away: 0 })).toBe('L');
  });
  it('neutral is home-framed', () => {
    expect(deriveResultLetter('N', { home: 2, away: 1 })).toBe('W');
  });
});

describe('buildLoreEntry — prediction math', () => {
  it('plurality, correct, confidence', () => {
    const e = buildLoreEntry(inputs());
    expect(e.prediction.called).toBe('W');
    expect(e.prediction.correct).toBe(true);
    expect(e.prediction.confidence).toBe(Math.round((812 / 1066) * 100)); // 76
    expect(e.prediction.total).toBe(1066);
  });

  it('called is null on a tie for top', () => {
    const e = buildLoreEntry(inputs({ predictionCounts: { W: 10, D: 10, L: 3 } }));
    expect(e.prediction.called).toBeNull();
    expect(e.prediction.correct).toBeNull();
  });

  it('called/correct/confidence are null on zero predictions', () => {
    const e = buildLoreEntry(inputs({ predictionCounts: { W: 0, D: 0, L: 0 } }));
    expect(e.prediction.called).toBeNull();
    expect(e.prediction.correct).toBeNull();
    expect(e.prediction.confidence).toBeNull();
  });

  it('correct is false when the plurality misread the result', () => {
    // Fans backed a win, Arsenal lost.
    const e = buildLoreEntry(inputs({ score: { home: 0, away: 2 } }));
    expect(e.result.r).toBe('L');
    expect(e.prediction.called).toBe('W');
    expect(e.prediction.correct).toBe(false);
  });
});

describe('buildLoreEntry — mood arc + standout cap', () => {
  it('captures samples + a dominant final mood', () => {
    const e = buildLoreEntry(inputs());
    expect(e.moodArc.samples.map((s) => s.t)).toEqual(['pre', 'ht', 'ft']);
    expect(e.moodArc.final.dominant).toBe('buzzing');
    expect(e.moodArc.final.n).toBe(1204);
  });

  it('caps standout takes at 5', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, handle: 'H', text: 't', up: 100 - i }));
    const e = buildLoreEntry(inputs({ standoutTakes: many }));
    expect(e.standoutTakes).toHaveLength(5);
    expect(e.standoutTakes[0].id).toBe('s0');
  });
});

describe('buildLoreEntry — summary (deterministic template)', () => {
  it('composes score + prediction + mood swing, no model', () => {
    const e = buildLoreEntry(inputs());
    expect(e.summary).toContain('4-1 v Spurs');
    expect(e.summary).toContain('called it');
    expect(e.summary).toContain('76%');
    expect(e.summary).toContain('nervy'); // ht dominant anxious → 'nervy'
  });

  it('buildSummary is pure over the core', () => {
    const e = buildLoreEntry(inputs());
    const { summary, verification, ...core } = e;
    void summary; void verification;
    expect(buildSummary(core)).toBe(e.summary);
  });
});

describe('buildLoreEntry — verification', () => {
  it('verified on honest data, with a recomputing content hash', () => {
    const e = buildLoreEntry(inputs());
    expect(e.verification.status).toBe('verified');
    expect(e.verification.checks.every((c) => c.status === 'pass')).toBe(true);
    expect(e.verification.contentHash).toBe(codexContentHash(e as unknown as Record<string, unknown>));
  });

  it('fails mood-bounds when a sample avg is out of range', () => {
    const e = buildLoreEntry(
      inputs({
        arc: [
          { t: 'ft', avg: 42, moods: { buzzing: 100, relieved: 0, anxious: 0, frustrated: 0 }, n: 10 },
        ],
        finalGauge: { avg: 42, n: 10 },
      }),
    );
    expect(e.verification.status).toBe('failed');
    expect(e.verification.checks.find((c) => c.kind === 'mood-bounds')?.status).toBe('fail');
  });

  it('fails mood-bounds when a mood split does not sum to ~100', () => {
    const e = buildLoreEntry(
      inputs({
        arc: [{ t: 'ft', avg: 7, moods: { buzzing: 10, relieved: 10, anxious: 10, frustrated: 10 }, n: 10 }],
        finalGauge: { avg: 7, n: 10 },
      }),
    );
    expect(e.verification.status).toBe('failed');
  });

  it('the content hash excludes verification (codex teeth)', () => {
    const e = buildLoreEntry(inputs());
    const tampered = { ...e, verification: { ...e.verification, status: 'failed' as const } } as LoreEntry;
    // Hash recomputes the same — verification is not part of the authored bytes.
    expect(codexContentHash(tampered as unknown as Record<string, unknown>)).toBe(e.verification.contentHash);
  });
});
