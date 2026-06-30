import { describe, expect, it } from 'vitest';
import { CARD_TTL_MS, isExpired, reconcileVerified, withTtl } from './staleness';
import type { VerifiedCard } from './types';

const NOW = Date.parse('2026-06-10T12:00:00Z');

function card(over: Partial<VerifiedCard> = {}): VerifiedCard {
  return {
    id: 'x',
    title: 'Arsenal sign midfielder',
    summary: 'Arsenal have signed a midfielder from Lyon on a five-year deal.',
    source: 'BBC Sport, The Athletic',
    sources: 2,
    verified: true,
    publishedAt: '2026-06-10T09:00:00Z',
    ...over,
  };
}

describe('TTL', () => {
  it('stamps an expiry ~72h out', () => {
    const c = withTtl(card(), NOW);
    expect(Date.parse(c.expiresAt!)).toBe(NOW + CARD_TTL_MS);
  });
  it('isExpired only after the TTL', () => {
    const c = withTtl(card(), NOW);
    expect(isExpired(c, NOW + CARD_TTL_MS - 1)).toBe(false);
    expect(isExpired(c, NOW + CARD_TTL_MS + 1)).toBe(true);
    expect(isExpired(card(), NOW)).toBe(false); // no TTL → never expires by time
  });
});

describe('reconcileVerified — retraction / supersession', () => {
  it('drops an expired prior card', () => {
    const stale = { ...card({ id: 'old' }), expiresAt: new Date(NOW - 1000).toISOString() };
    const out = reconcileVerified([], [stale], NOW);
    expect(out).toHaveLength(0);
  });

  it('keeps a fresh prior card with no overlapping fresh story', () => {
    const prior = withTtl(card({ id: 'old', title: 'Saka signs new contract', summary: 'Saka commits his future to the club.' }), NOW);
    const fresh = withTtl(card({ id: 'new', title: 'Arsenal sign defender', summary: 'A centre-back arrives from Italy.' }), NOW);
    const out = reconcileVerified([fresh], [prior], NOW);
    expect(out.map((c) => c.id).sort()).toEqual(['new', 'old']);
  });

  it('supersedes a same-subject prior card with the fresher corroborated update', () => {
    // A real corroborated update names the same subject (player + club + move),
    // so it shares the salient entities even as the verbs flip from "agree" to
    // "off" — that overlap is what evicts the now-false earlier card.
    const prior = withTtl(
      card({ id: 'old', title: 'Arsenal agree Hincapie transfer', summary: 'Arsenal agree a transfer deal to sign defender Hincapie from Leverkusen.' }),
      NOW - 1000,
    );
    const fresh = withTtl(
      card({ id: 'new', title: 'Arsenal Hincapie transfer collapses', summary: 'Arsenal transfer move to sign defender Hincapie from Leverkusen now off.' }),
      NOW,
    );
    const out = reconcileVerified([fresh], [prior], NOW);
    expect(out.map((c) => c.id)).toEqual(['new']); // stale "agree" card evicted
  });

  it('same id → fresh re-publish replaces the prior', () => {
    const prior = withTtl(card({ id: 'same' }), NOW - 1000);
    const fresh = withTtl(card({ id: 'same', summary: 'updated body' }), NOW);
    const out = reconcileVerified([fresh], [prior], NOW);
    expect(out).toHaveLength(1);
    expect(out[0].summary).toBe('updated body');
  });
});
