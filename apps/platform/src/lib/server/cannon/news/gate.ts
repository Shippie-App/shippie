/**
 * The Cannon — multi-source news verification gate (pure, fully unit-tested).
 *
 * Pipeline, per story:
 *   1. CLUSTER candidates into stories (deterministic — see `clusterKey`).
 *   2. SUMMARISE each story once (gateway).
 *   3. VERIFY the summary against the story's raw reports (gateway).
 *   4. PUBLISH ONLY when: distinct corroborating sources >= minSources,
 *      confidence >= minConfidence (0.7), and the gateway said faithful.
 *      The default remains two sources; callers may lower `minSources` to 1
 *      for cards that will be displayed as "Reported", never "Verified".
 *
 * Determinism: same candidates + same gateway → same ordered cards. Clustering,
 * source counting, and the held-log are all order-stable.
 */
import type { NewsGateway, RawCandidate, VerifiedCard } from './types';
import {
  areIndependentSources,
  fingerprintTokens,
  registeredDomain,
  type SourceFingerprint,
} from './sources';

export interface GateOptions {
  minSources?: number;
  minConfidence?: number;
  /** Injectable for tests; defaults to console.warn. */
  log?: (msg: string) => void;
}

export const DEFAULT_MIN_SOURCES = 2;
export const DEFAULT_MIN_CONFIDENCE = 0.7;

/**
 * Deterministic story key. If a candidate carries an explicit `clusterKey`
 * (not part of the public type but tolerated for callers that pre-cluster), it
 * wins. Otherwise we normalise the title — lowercase, strip punctuation,
 * collapse whitespace, drop very common filler words — so two sources reporting
 * the same headline in near-identical words land in one story. Intentionally
 * simple and conservative: when in doubt, two differently-worded titles stay
 * separate (a separate single-source story is HELD, never wrongly merged).
 */
const FILLER = new Set([
  'the', 'a', 'an', 'to', 'of', 'in', 'on', 'for', 'and', 'as', 'at', 'is', 'are',
  'has', 'have', 'with', 'after', 'over', 'into', 'from', 'by',
]);

export function clusterKey(candidate: RawCandidate): string {
  const explicit = (candidate as { clusterKey?: unknown }).clusterKey;
  if (typeof explicit === 'string' && explicit) return explicit;
  return candidate.title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))
    .sort()
    .join(' ');
}

/** The fingerprint a candidate contributes to de-syndication: registered domain
 * (from url, falling back to sourceName) + a body shingle set. */
function candidateFingerprint(c: RawCandidate): SourceFingerprint {
  return {
    domain: registeredDomain(c.url ?? c.sourceName),
    tokens: fingerprintTokens(`${c.title} ${c.text}`),
  };
}

/**
 * Distinct INDEPENDENT source names, order-preserving (first-seen wins). Two
 * candidates count as the same source — and so collapse to one name — when they
 * are NOT independent: same registered domain (subdomain/path of one outlet) OR
 * a near-duplicate body (lightly-rewritten syndicated wire copy). This is the
 * honesty-critical bit: it stops two sites running the same wire story from
 * fooling the >= 2-source gate.
 */
function distinctSources(candidates: RawCandidate[]): string[] {
  const accepted: Array<{ name: string; fp: SourceFingerprint }> = [];
  for (const c of candidates) {
    const fp = candidateFingerprint(c);
    const isNew = accepted.every((a) => areIndependentSources(a.fp, fp));
    if (isNew && !accepted.some((a) => a.name === c.sourceName)) {
      accepted.push({ name: c.sourceName, fp });
    }
  }
  return accepted.map((a) => a.name);
}

/** "BBC Sport, The Athletic + 1 more" — a compact, honest provenance line. */
function sourceLine(names: string[]): string {
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} + ${names.length - 2} more`;
}

/**
 * Run the gate. Returns only the cards that cleared every threshold, in stable
 * order (earliest publishedAt first, then cluster key). Held stories are logged.
 */
export async function gateNews(
  candidates: RawCandidate[],
  gateway: NewsGateway,
  opts: GateOptions = {},
): Promise<VerifiedCard[]> {
  const minSources = opts.minSources ?? DEFAULT_MIN_SOURCES;
  const minConfidence = opts.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const log = opts.log ?? ((m: string) => console.warn(m));

  if (candidates.length === 0) return [];

  // Group into stories, preserving first-seen order of the keys.
  const stories = new Map<string, RawCandidate[]>();
  for (const c of candidates) {
    const key = clusterKey(c);
    const bucket = stories.get(key);
    if (bucket) bucket.push(c);
    else stories.set(key, [c]);
  }

  const cards: Array<{ card: VerifiedCard; key: string }> = [];
  let held = 0;

  for (const [key, group] of stories) {
    const groupSources = distinctSources(group);

    // Early single-source hold — no point asking the model to verify something
    // only one outlet has reported. (No fabrication without corroboration.)
    if (groupSources.length < minSources) {
      held++;
      log(`[cannon-news] HELD "${group[0].title}" — only ${groupSources.length} source(s), need ${minSources}`);
      continue;
    }

    // Summarise once per story (deterministic: drive off the earliest report).
    const lead = [...group].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt))[0];
    const summary = await gateway.summarise(lead);
    const verdict = await gateway.verify(summary, group);

    const corroborating = distinctSources(
      group.filter((c) => verdict.corroboratingSources.includes(c.sourceName)),
    );

    const passes =
      verdict.faithful &&
      verdict.confidence >= minConfidence &&
      corroborating.length >= minSources;

    if (!passes) {
      held++;
      const why = !verdict.faithful
        ? 'not faithful'
        : verdict.confidence < minConfidence
          ? `confidence ${verdict.confidence.toFixed(2)} < ${minConfidence}`
          : `${corroborating.length} corroborating source(s) < ${minSources}`;
      log(`[cannon-news] HELD "${group[0].title}" — ${why}`);
      continue;
    }

    cards.push({
      key,
      card: {
        id: lead.id,
        title: summary.title,
        summary: summary.body,
        source: sourceLine(corroborating),
        sources: corroborating.length,
        verified: corroborating.length >= DEFAULT_MIN_SOURCES,
        publishedAt: lead.publishedAt,
      },
    });
  }

  if (held > 0) log(`[cannon-news] gate held ${held} story/stories; published ${cards.length}`);

  return cards
    .sort(
      (a, b) =>
        Date.parse(a.card.publishedAt) - Date.parse(b.card.publishedAt) ||
        a.key.localeCompare(b.key),
    )
    .map((c) => c.card);
}
