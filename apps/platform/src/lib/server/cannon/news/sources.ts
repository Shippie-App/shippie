/**
 * The Cannon — source tiering, registered-domain extraction, and content
 * fingerprinting for the de-syndication gate.
 *
 * The honesty problem this solves: the publish rule requires >= 2 DISTINCT
 * sources. But wire copy (PA, Reuters) gets syndicated and lightly rewritten
 * across many sites — two sites running the same wire story are NOT two
 * independent confirmations. So "distinct source" must mean BOTH:
 *   (a) a different registered domain (eTLD+1) — subdomains/paths of one outlet
 *       collapse to one source; AND
 *   (b) a different content fingerprint — paraphrased syndication of the same
 *       body collapses to one source.
 * Only when two reports differ on BOTH axes do they count as independent.
 */

/**
 * A compact public-suffix set covering the multi-label TLDs our football
 * sources actually use (.co.uk, .org.uk, .com.au, …). Not the full PSL — just
 * enough that `news.bbc.co.uk` → `bbc.co.uk`, not `co.uk`. Unknown multi-label
 * suffixes fall back to the last two labels, which is correct for .com/.org/etc.
 */
const MULTI_LABEL_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'net.uk', 'sch.uk', 'gov.uk', 'ac.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'com.br', 'co.za', 'com.es',
]);

/**
 * Registered domain (eTLD+1) of a url or host. `https://www.bbc.co.uk/sport/x`
 * → `bbc.co.uk`. Falls back to the lowercased input when it can't parse a host.
 */
export function registeredDomain(input: string): string {
  let host = input;
  try {
    // Tolerate both full urls and bare hosts.
    host = new URL(input.includes('://') ? input : `https://${input}`).hostname;
  } catch {
    host = input;
  }
  host = host.toLowerCase().replace(/^www\./, '');
  const labels = host.split('.').filter(Boolean);
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join('.');
  const lastThree = labels.slice(-3).join('.');
  if (MULTI_LABEL_SUFFIXES.has(lastTwo)) return lastThree;
  return lastTwo;
}

/**
 * A content fingerprint: the sorted set of word-shingle tokens of the body,
 * lowercased and stripped of punctuation. Two bodies are "the same story" when
 * their token sets overlap heavily (Jaccard >= threshold) — robust to light
 * rewriting (reordered sentences, swapped synonyms leave most shingles intact).
 */
const STOPWORDS = new Set([
  'the', 'a', 'an', 'to', 'of', 'in', 'on', 'for', 'and', 'as', 'at', 'is', 'are',
  'has', 'have', 'with', 'after', 'over', 'into', 'from', 'by', 'that', 'this',
  'was', 'were', 'be', 'been', 'it', 'its', 'his', 'her', 'their', 'he', 'she',
]);

export function fingerprintTokens(text: string): Set<string> {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  // Content-word set (stopwords already dropped). For football news the signal
  // is shared entities (player/club/fee/competition names), so a bag-of-content-
  // words Jaccard separates syndication (high overlap) from genuinely
  // independent reports (low overlap) AND still catches an UPDATE on the same
  // subject (the named entities persist even when the verbs change), which a
  // bigram shingle would miss. Unrelated stories share almost no content words.
  return new Set(words);
}

/** Jaccard overlap of two token sets, 0..1. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Above this overlap, two bodies are treated as the SAME story (syndicated). */
export const SYNDICATION_JACCARD = 0.6;
/**
 * A fingerprint must carry at least this many content tokens before it's allowed
 * to TRIGGER a syndication collapse. Two thin reports (an empty/near-empty body)
 * aren't proof of syndication — you can't claim wire-copy reuse without enough
 * text to compare — so below this we fall back to domain-only independence.
 */
export const MIN_FINGERPRINT_FOR_SYNDICATION = 4;

export interface SourceFingerprint {
  domain: string;
  tokens: Set<string>;
}

/**
 * Decide whether two reports are INDEPENDENT sources. They are independent only
 * if they differ on BOTH axes: a different registered domain AND a body that is
 * not a near-duplicate. Same domain → same outlet → one source. Near-duplicate
 * body across two domains → syndicated wire copy → one source. When either body
 * is too thin to fingerprint reliably, only the domain axis is used (we don't
 * collapse genuinely-distinct outlets just because both ran a bare headline).
 */
export function areIndependentSources(a: SourceFingerprint, b: SourceFingerprint): boolean {
  if (a.domain && a.domain === b.domain) return false;
  const comparable =
    a.tokens.size >= MIN_FINGERPRINT_FOR_SYNDICATION &&
    b.tokens.size >= MIN_FINGERPRINT_FOR_SYNDICATION;
  if (comparable && jaccard(a.tokens, b.tokens) >= SYNDICATION_JACCARD) return false;
  return true;
}

// ── Default Arsenal source list (tiered) ─────────────────────────────────────

export type SourceTier = 'official' | 'major' | 'beat';

export interface ConfiguredSource {
  url: string;
  name: string;
  tier: SourceTier;
}

/**
 * The default tiered Arsenal/football RSS feed list, used when
 * `CANNON_NEWS_SOURCES` is unset. Tiered so "club official" alone can never
 * self-corroborate: the gate's de-syndication + >= 2 distinct sources rule means
 * a story needs at least the official feed PLUS one independent major, or two
 * independent majors. All are public RSS endpoints that permit automated fetch +
 * re-summary (cards carry a reformulated summary, no outbound link).
 */
export const DEFAULT_SOURCES: ConfiguredSource[] = [
  { url: 'https://www.arsenal.com/rss.xml', name: 'Arsenal.com', tier: 'official' },
  { url: 'https://feeds.bbci.co.uk/sport/football/teams/arsenal/rss.xml', name: 'BBC Sport', tier: 'major' },
  { url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', name: 'BBC Football', tier: 'major' },
  { url: 'https://www.theguardian.com/football/arsenal/rss', name: 'The Guardian', tier: 'major' },
  { url: 'https://www.theguardian.com/football/rss', name: 'The Guardian Football', tier: 'major' },
  { url: 'https://www.skysports.com/rss/12040', name: 'Sky Sports', tier: 'major' },
  { url: 'https://www.football.london/arsenal-fc/?service=rss', name: 'football.london', tier: 'beat' },
];

/**
 * Parse the operator-supplied `CANNON_NEWS_SOURCES`. Accepts newline/comma
 * separated entries, each either a bare url or `Name|tier|url` /
 * `url|Name|tier` (order-tolerant: the url is the token containing '://').
 * Falls back to DEFAULT_SOURCES when unset/empty.
 */
export function parseSources(raw: string | undefined): ConfiguredSource[] {
  const entries = (raw ?? '')
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) return DEFAULT_SOURCES;

  const tiers = new Set<SourceTier>(['official', 'major', 'beat']);
  return entries.map((entry) => {
    const parts = entry.split('|').map((p) => p.trim()).filter(Boolean);
    const url = parts.find((p) => p.includes('://')) ?? parts[0];
    const tier = (parts.find((p) => tiers.has(p as SourceTier)) as SourceTier) ?? 'major';
    const name =
      parts.find((p) => p !== url && p !== tier) ??
      registeredDomain(url) ??
      url;
    return { url, name, tier };
  });
}
