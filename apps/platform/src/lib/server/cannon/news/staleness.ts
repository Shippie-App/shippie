/**
 * The Cannon — verified-card staleness + retraction/supersession.
 *
 * A verified news card is true at publish time, but football news moves: a
 * rumour gets denied, a "close to signing" becomes "signed elsewhere". Without
 * this, a once-corroborated card would sit in the feed as "verified" forever.
 *
 * Two mechanisms:
 *   1. TTL — every card carries `expiresAt`; expired cards are dropped.
 *   2. Supersession — when a freshly-vetted card covers the SAME subject as an
 *      existing card (overlapping content fingerprint) it REPLACES it, so a
 *      later corroborated update (incl. a denial/correction) evicts the stale
 *      one immediately rather than waiting for the TTL.
 */
import type { VerifiedCard } from './types';
import { fingerprintTokens, jaccard } from './sources';

/** Default lifetime of a verified card before it goes stale (~72h). */
export const CARD_TTL_MS = 72 * 60 * 60 * 1000;

/**
 * Above this fingerprint overlap, a new card is treated as covering the SAME
 * subject as an old one, so the new card supersedes the old. Lower than the
 * de-syndication threshold: an UPDATE to a story (e.g. "deal off") shares the
 * names/club vocabulary but rewrites the verbs, so we want to catch looser
 * overlaps as "same subject, newer truth".
 */
export const SUPERSEDE_JACCARD = 0.3;

/** Stamp a TTL onto a freshly-vetted card (idempotent — overwrites any prior). */
export function withTtl(card: VerifiedCard, nowMs: number, ttlMs = CARD_TTL_MS): VerifiedCard {
  return { ...card, expiresAt: new Date(nowMs + ttlMs).toISOString() };
}

/** True when a card's TTL has elapsed. Cards without a TTL never expire by time. */
export function isExpired(card: VerifiedCard, nowMs: number): boolean {
  if (!card.expiresAt) return false;
  const ms = Date.parse(card.expiresAt);
  return !Number.isNaN(ms) && ms <= nowMs;
}

function cardTokens(card: VerifiedCard): Set<string> {
  return fingerprintTokens(`${card.title} ${card.summary}`);
}

/**
 * Reconcile the freshly-vetted cards against the existing verified set:
 *   - drop existing cards that have expired (TTL) — stale truth doesn't linger;
 *   - drop existing cards SUPERSEDED by a fresher card on the same subject
 *     (same id, OR a strong fingerprint overlap) — the newer corroborated story
 *     wins, so a denied/updated rumour is evicted;
 *   - the fresh cards (already TTL-stamped) lead; surviving older verified cards
 *     follow, newest-first.
 *
 * Pure + deterministic. Returns the merged verified list (caller re-attaches any
 * editorial url-items separately).
 */
export function reconcileVerified(
  fresh: VerifiedCard[],
  existing: VerifiedCard[],
  nowMs: number,
): VerifiedCard[] {
  const freshById = new Set(fresh.map((c) => c.id));
  const freshTokens = fresh.map((c) => ({ id: c.id, tokens: cardTokens(c) }));

  const survivors = existing.filter((old) => {
    if (freshById.has(old.id)) return false; // same id → fresh re-publish wins
    if (isExpired(old, nowMs)) return false; // TTL elapsed → drop
    const oldTokens = cardTokens(old);
    const superseded = freshTokens.some((f) => jaccard(f.tokens, oldTokens) >= SUPERSEDE_JACCARD);
    return !superseded; // a fresher card on the same subject evicts this one
  });

  const byNewest = (a: VerifiedCard, b: VerifiedCard) =>
    Date.parse(b.publishedAt) - Date.parse(a.publishedAt);

  return [...fresh].sort(byNewest).concat(survivors.sort(byNewest));
}
