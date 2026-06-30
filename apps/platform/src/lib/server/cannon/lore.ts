/**
 * The Cannon — match-lore rollup builder (pure, non-route, unit-tested).
 *
 * At full-time the ingest cron captures the ephemeral matchday — the Terrace
 * thread, the post-match Gauge, the prediction spread — into ONE saved, audited
 * lore entry. This module is the honest-by-construction core: it COMPUTES every
 * number from captured data (never re-types), derives a deterministic summary
 * (no model), and stamps a verification block by re-running the audit checks +
 * the content hash. A failed check yields verification.status === 'failed', and
 * the cron logs-and-skips publishing it (see cannon-ingest.ts §4.1).
 *
 * Mirrors the codex verification discipline: `codexContentHash` over the sorted
 * authored entry (verification excluded) is the teeth the schema validator
 * re-checks at publish.
 */
import { codexContentHash } from '../feeds/codex-hash';
import type { CannonMatchEvent, CannonScore } from './providers/types';

export type Venue = 'H' | 'A' | 'N';
export type ResultLetter = 'W' | 'D' | 'L';
export type Mood = 'buzzing' | 'relieved' | 'anxious' | 'frustrated';
export type ArcPhase = 'pre' | 'ht' | 'ft';

export type MoodSplit = Record<Mood, number>;

export interface MoodArcSample {
  t: ArcPhase;
  avg: number | null;
  moods: MoodSplit;
  n: number;
}

export interface MoodArc {
  samples: MoodArcSample[];
  final: { avg: number | null; dominant: Mood | null; n: number };
}

export interface PredictionBlock {
  counts: { W: number; D: number; L: number };
  total: number;
  called: ResultLetter | null;
  correct: boolean | null;
  confidence: number | null;
}

export interface StandoutTake {
  id: string;
  handle: string;
  text: string;
  up: number;
}

export interface LoreCheck {
  kind: 'result-reconciles' | 'prediction-recomputes' | 'mood-bounds';
  status: 'pass' | 'fail';
}

export interface LoreVerification {
  status: 'verified' | 'failed';
  contentHash: string;
  rolledAt: string;
  checks: LoreCheck[];
}

export interface LoreEntry {
  matchId: string;
  kind: 'match-lore';
  playedAt: string;
  opponent: string;
  opponentShort: string;
  venue: Venue;
  comp: string;
  result: {
    score: { home: number; away: number };
    r: ResultLetter;
    events: CannonMatchEvent[];
  };
  prediction: PredictionBlock;
  moodArc: MoodArc;
  standoutTakes: StandoutTake[];
  summary: string;
  takeCount: number;
  illustrative?: boolean;
  verification: LoreVerification;
}

export const STANDOUT_CAP = 5;
const MOODS: Mood[] = ['buzzing', 'relieved', 'anxious', 'frustrated'];

/**
 * Result letter from Arsenal's perspective. At a home venue Arsenal is the home
 * side, away venue the away side; a neutral (Community Shield) is treated as
 * home-framed (the score is always stored Arsenal-first, §providers). A draw is
 * always D regardless of venue.
 */
export function deriveResultLetter(venue: Venue, score: CannonScore): ResultLetter {
  if (score.home === score.away) return 'D';
  const arsenalIsHome = venue === 'H' || venue === 'N';
  const arsenalScored = arsenalIsHome ? score.home : score.away;
  const oppScored = arsenalIsHome ? score.away : score.home;
  return arsenalScored > oppScored ? 'W' : 'L';
}

/** Strict plurality pick. null on a tie for top, or when nobody predicted. */
function pluralityPick(counts: { W: number; D: number; L: number }): ResultLetter | null {
  const entries: Array<[ResultLetter, number]> = [
    ['W', counts.W],
    ['D', counts.D],
    ['L', counts.L],
  ];
  const total = counts.W + counts.D + counts.L;
  if (total === 0) return null;
  let max = -1;
  let pick: ResultLetter | null = null;
  let tie = false;
  for (const [letter, n] of entries) {
    if (n > max) {
      max = n;
      pick = letter;
      tie = false;
    } else if (n === max) {
      tie = true;
    }
  }
  return tie ? null : pick;
}

function moodSplitFrom(raw: Partial<Record<string, number>> | undefined): MoodSplit {
  const split = { buzzing: 0, relieved: 0, anxious: 0, frustrated: 0 } as MoodSplit;
  if (raw) for (const m of MOODS) split[m] = typeof raw[m] === 'number' ? (raw[m] as number) : 0;
  return split;
}

function dominantMood(split: MoodSplit): Mood | null {
  let max = -1;
  let top: Mood | null = null;
  for (const m of MOODS) {
    if (split[m] > max) {
      max = split[m];
      top = m;
    }
  }
  return max > 0 ? top : null;
}

const MOOD_PHRASE: Record<Mood, { from: string; to: string }> = {
  buzzing: { from: 'buzzing', to: 'euphoria' },
  relieved: { from: 'relieved', to: 'relief' },
  anxious: { from: 'nervy', to: 'anxiety' },
  frustrated: { from: 'frustrated', to: 'frustration' },
};

/**
 * Deterministic summary — a template, never a model call, so it is auditable and
 * can never hallucinate. Composed from frozen fields only: scoreline, a
 * prediction-outcome clause, and a mood-swing clause from the arc's first→last
 * dominant mood.
 */
export function buildSummary(entry: Omit<LoreEntry, 'summary' | 'verification'>): string {
  const { result, prediction, moodArc } = entry;
  const scoreLine = `${result.score.home}-${result.score.away}`;

  let predClause = '';
  if (prediction.called != null && prediction.confidence != null) {
    if (prediction.correct) {
      predClause = ` The North Bank called it (${prediction.confidence}% backed the ${labelFor(prediction.called)}).`;
    } else {
      predClause = ` It caught the North Bank out (${prediction.confidence}% had backed a ${labelFor(prediction.called)}).`;
    }
  }

  let moodClause = '';
  const withN = moodArc.samples.filter((s) => s.n > 0);
  if (withN.length >= 2) {
    const first = dominantMood(withN[0].moods);
    const last = dominantMood(withN[withN.length - 1].moods);
    if (first && last) {
      if (first === last) {
        moodClause = ` The mood stayed ${MOOD_PHRASE[first].from} throughout.`;
      } else {
        moodClause = ` The mood swung from ${MOOD_PHRASE[first].from} to ${MOOD_PHRASE[last].to} by full time.`;
      }
    }
  }

  return `${scoreLine} v ${entry.opponent}.${predClause}${moodClause}`.trim();
}

function labelFor(r: ResultLetter): string {
  return r === 'W' ? 'win' : r === 'D' ? 'draw' : 'defeat';
}

export interface BuildLoreInputs {
  matchId: string;
  playedAt: string;
  opponent: string;
  opponentShort: string;
  venue: Venue;
  comp: string;
  score: CannonScore;
  events: CannonMatchEvent[];
  /** Prediction counts as captured (the predictions/+server.ts GROUP BY shape). */
  predictionCounts: { W: number; D: number; L: number };
  /** Phase-bucketed gauge snapshots, ordered pre→ht→ft (absent phases simply skipped). */
  arc: Array<{ t: ArcPhase; avg: number | null; moods: Partial<Record<string, number>>; n: number }>;
  /** Final gauge aggregate at FT. */
  finalGauge: { avg: number | null; n: number };
  standoutTakes: StandoutTake[];
  takeCount: number;
  rolledAt: string;
  illustrative?: boolean;
}

/** True when a mood split sums to ~100 (±1 for rounding) or is empty (n===0 → all 0). */
function moodSplitOk(split: MoodSplit, n: number): boolean {
  const sum = MOODS.reduce((s, m) => s + split[m], 0);
  if (n === 0) return sum === 0;
  return Math.abs(sum - 100) <= 1;
}

function avgOk(avg: number | null): boolean {
  return avg == null || (avg >= 1 && avg <= 10);
}

/**
 * Assemble + audit a lore entry. Pure: same inputs → same bytes (modulo the
 * caller-supplied rolledAt). Derives result.r, the prediction verdict, the
 * mood arc, the deterministic summary, runs the three audit checks, and stamps
 * verification + codexContentHash. A failed check → verification.status:'failed'.
 */
export function buildLoreEntry(inputs: BuildLoreInputs): LoreEntry {
  const r = deriveResultLetter(inputs.venue, inputs.score);

  const counts = {
    W: inputs.predictionCounts.W,
    D: inputs.predictionCounts.D,
    L: inputs.predictionCounts.L,
  };
  const total = counts.W + counts.D + counts.L;
  const called = pluralityPick(counts);
  const prediction: PredictionBlock = {
    counts,
    total,
    called,
    correct: called == null ? null : called === r,
    confidence: total > 0 ? Math.round((counts.W / total) * 100) : null,
  };

  const samples: MoodArcSample[] = inputs.arc.map((s) => ({
    t: s.t,
    avg: s.avg,
    moods: moodSplitFrom(s.moods),
    n: s.n,
  }));

  const ftSample = samples.find((s) => s.t === 'ft');
  const finalSplit = ftSample?.moods ?? { buzzing: 0, relieved: 0, anxious: 0, frustrated: 0 };
  const moodArc: MoodArc = {
    samples,
    final: {
      avg: inputs.finalGauge.avg,
      dominant: dominantMood(finalSplit),
      n: inputs.finalGauge.n,
    },
  };

  const standoutTakes = inputs.standoutTakes.slice(0, STANDOUT_CAP);

  const core: Omit<LoreEntry, 'summary' | 'verification'> = {
    matchId: inputs.matchId,
    kind: 'match-lore',
    playedAt: inputs.playedAt,
    opponent: inputs.opponent,
    opponentShort: inputs.opponentShort,
    venue: inputs.venue,
    comp: inputs.comp,
    result: { score: { home: inputs.score.home, away: inputs.score.away }, r, events: inputs.events },
    prediction,
    moodArc,
    standoutTakes,
    takeCount: inputs.takeCount,
    ...(inputs.illustrative ? { illustrative: true as const } : {}),
  };

  const summary = buildSummary(core);

  // ── The three audit checks (re-run on the freshly-computed entry) ──────────
  const checks: LoreCheck[] = [];

  // result-reconciles: r must agree with venue + score.
  const resultOk = r === deriveResultLetter(inputs.venue, inputs.score);
  checks.push({ kind: 'result-reconciles', status: resultOk ? 'pass' : 'fail' });

  // prediction-recomputes: total === sum, confidence === round(W/total*100) or
  // null, called === strict plurality, correct === (called===r) or null.
  const predOk =
    total === counts.W + counts.D + counts.L &&
    prediction.confidence === (total > 0 ? Math.round((counts.W / total) * 100) : null) &&
    prediction.called === pluralityPick(counts) &&
    prediction.correct === (called == null ? null : called === r);
  checks.push({ kind: 'prediction-recomputes', status: predOk ? 'pass' : 'fail' });

  // mood-bounds: each sample avg in [1,10] (or null), each split ~100 or 0, n>=0.
  const moodOk =
    samples.every((s) => avgOk(s.avg) && moodSplitOk(s.moods, s.n) && s.n >= 0) &&
    avgOk(moodArc.final.avg) &&
    moodArc.final.n >= 0;
  checks.push({ kind: 'mood-bounds', status: moodOk ? 'pass' : 'fail' });

  const allPass = checks.every((c) => c.status === 'pass');

  const authored = { ...core, summary };
  const contentHash = codexContentHash(authored as unknown as Record<string, unknown>);

  return {
    ...core,
    summary,
    verification: {
      status: allPass ? 'verified' : 'failed',
      contentHash,
      rolledAt: inputs.rolledAt,
      checks,
    },
  };
}
