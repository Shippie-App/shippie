/**
 * The Cannon — AI-verified news pipeline types (Phase 4).
 *
 * The honesty contract, encoded in types:
 *   - A `RawCandidate` is an unverified report from one named source.
 *   - A `VerifiedCard` is the ONLY linkless summary card this pipeline writes to
 *     `cannon.news.v1`. Two-source cards carry `verified:true`; one-source cards
 *     carry `verified:false` and are displayed as reported, not confirmed.
 *   - The `NewsGateway` is the single seam through which a model touches the
 *     data. It is injectable (so every test uses a mock) and the whole pipeline
 *     no-ops when no gateway is configured (manual mode), exactly like the
 *     football-data provider gate.
 *
 * Nothing in this module fabricates: a summary is only ever derived from the
 * raw candidate text, and a card only publishes when the gateway deems the
 * summary FAITHFUL against the source text. Multi-source cards are marked
 * verified; single-source cards are marked reported.
 */

/** One unverified report, as ingested from a source feed (RSS, API, …). */
export interface RawCandidate {
  /** Stable id for this report (e.g. a hash of source+url, or the feed guid). */
  id: string;
  /** Human-readable source name, recorded as corroboration provenance. */
  sourceName: string;
  /** The original article url, if any (used only for ingestion/dedupe — never published). */
  url?: string;
  title: string;
  text: string;
  /** ISO timestamp the source published the report. */
  publishedAt: string;
}

/**
 * A vetted news card — the gate's only output shape. `verified:true` is reserved
 * for cards with at least two independent corroborating sources. `verified:false`
 * means one reputable source was model-checked for faithfulness and must be
 * displayed as "Reported". There is deliberately no `url` field: the summary is
 * the content, with provenance shown separately.
 */
export interface VerifiedCard {
  id: string;
  title: string;
  summary: string;
  /** A display source line, e.g. "BBC Sport, The Athletic + 1 more". */
  source: string;
  sources: number;
  verified: boolean;
  publishedAt: string;
  /**
   * ISO instant after which this verified card is considered stale and is
   * dropped on the next ingest — so a once-true rumour can't linger as "fact"
   * forever. A later corroborated story that contradicts/updates it supersedes
   * it before the TTL even elapses (see staleness.ts).
   */
  expiresAt?: string;
}

/**
 * The model seam. Two operations, both async, both pure w.r.t. their inputs:
 *   - `summarise` turns the corroborating reports into a tight, own-words card.
 *   - `verify` checks that summary back against the raw reports and reports a
 *     confidence, which sources actually corroborate, and whether the summary
 *     is faithful (i.e. invents nothing not supported by the sources).
 *
 * A real implementation prompts a model with invention-forbidding instructions;
 * the tests pass a deterministic mock. The gate trusts `verify` as the arbiter
 * of truth — it NEVER emits a card the gateway didn't deem faithful.
 */
export interface NewsGateway {
  summarise(candidate: RawCandidate): Promise<{ title: string; body: string }>;
  /** Verify the summary against the corroborating raw candidates. */
  verify(
    summary: { title: string; body: string },
    corroborating: RawCandidate[],
  ): Promise<{ confidence: number; corroboratingSources: string[]; faithful: boolean }>;
}
