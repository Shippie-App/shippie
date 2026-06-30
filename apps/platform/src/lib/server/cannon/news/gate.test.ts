import { describe, expect, it, vi } from 'vitest';
import { gateNews } from './gate';
import type { NewsGateway, RawCandidate } from './types';

function candidate(over: Partial<RawCandidate> = {}): RawCandidate {
  return {
    id: 'c1',
    sourceName: 'BBC Sport',
    url: 'https://bbc.co.uk/sport/x',
    title: 'Arsenal sign new midfielder on five-year deal',
    text: 'Arsenal have completed the signing of a midfielder.',
    publishedAt: '2026-06-10T09:00:00Z',
    ...over,
  };
}

/**
 * A deterministic mock gateway. `verify` corroborates whatever sources it's
 * given by default; knobs let each test force faithful/confidence/which sources.
 */
function mockGateway(over: Partial<NewsGateway> & { confidence?: number; faithful?: boolean } = {}): NewsGateway {
  const confidence = over.confidence ?? 0.92;
  const faithful = over.faithful ?? true;
  return {
    summarise:
      over.summarise ??
      (async (c) => ({ title: c.title, body: `Summary: ${c.title}` })),
    verify:
      over.verify ??
      (async (_summary, corroborating) => ({
        confidence,
        corroboratingSources: corroborating.map((c) => c.sourceName),
        faithful,
      })),
  };
}

describe('gateNews — the multi-source verification gate', () => {
  it('publishes one verified card for a 2+ source, faithful, high-confidence story', async () => {
    const candidates = [
      // Same headline (so they cluster) but DISTINCT outlets (different
      // registered domains) and distinct, independently-written bodies → two
      // genuinely independent sources under de-syndication.
      candidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/sport/x', text: 'Arsenal have completed a deal worth a reported fee for the player.' }),
      candidate({ id: 'b', sourceName: 'The Athletic', url: 'https://theathletic.com/y', title: 'Arsenal sign new midfielder on a five-year deal', text: 'Arteta confirms the midfielder passed a medical and joins the squad.' }),
    ];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(1);
    expect(cards[0].verified).toBe(true);
    expect(cards[0].sources).toBeGreaterThanOrEqual(2);
    expect(cards[0]).not.toHaveProperty('url');
    expect(cards[0].source).toContain('BBC Sport');
  });

  it('HOLDS a single-source story (no card, no gateway call to verify)', async () => {
    const verify = vi.fn(async () => ({ confidence: 1, corroboratingSources: ['BBC Sport'], faithful: true }));
    const gateway = mockGateway({ verify });
    const cards = await gateNews([candidate({ id: 'solo' })], gateway, { log: () => {} });
    expect(cards).toHaveLength(0);
    expect(verify).not.toHaveBeenCalled();
  });

  it('can publish a single-source story as reported when a caller explicitly lowers minSources', async () => {
    const cards = await gateNews([candidate({ id: 'solo' })], mockGateway(), { minSources: 1, log: () => {} });
    expect(cards).toHaveLength(1);
    expect(cards[0].sources).toBe(1);
    expect(cards[0].verified).toBe(false);
  });

  it('HOLDS an unfaithful summary even with many sources', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport' }),
      candidate({ id: 'b', sourceName: 'The Athletic' }),
      candidate({ id: 'c', sourceName: 'Sky Sports' }),
    ];
    const cards = await gateNews(candidates, mockGateway({ faithful: false }), { log: () => {} });
    expect(cards).toHaveLength(0);
  });

  it('HOLDS a low-confidence story', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport' }),
      candidate({ id: 'b', sourceName: 'The Athletic' }),
    ];
    const cards = await gateNews(candidates, mockGateway({ confidence: 0.4 }), { log: () => {} });
    expect(cards).toHaveLength(0);
  });

  it('HOLDS when fewer than minSources actually corroborate (gateway names only one)', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport' }),
      candidate({ id: 'b', sourceName: 'The Athletic' }),
    ];
    const gateway = mockGateway({
      verify: async () => ({ confidence: 0.95, corroboratingSources: ['BBC Sport'], faithful: true }),
    });
    const cards = await gateNews(candidates, gateway, { log: () => {} });
    expect(cards).toHaveLength(0);
  });

  it('returns [] for empty input', async () => {
    expect(await gateNews([], mockGateway(), { log: () => {} })).toEqual([]);
  });

  it('counts only DISTINCT sources — three reports from one outlet is still one source', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport' }),
      candidate({ id: 'b', sourceName: 'BBC Sport' }),
      candidate({ id: 'c', sourceName: 'BBC Sport' }),
    ];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(0);
  });

  it('separates differently-worded headlines into distinct (held) stories', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport', title: 'Arsenal sign midfielder' }),
      candidate({ id: 'b', sourceName: 'The Athletic', title: 'Saka signs new contract' }),
    ];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(0); // each is single-source within its own cluster
  });

  it('clusters via an explicit clusterKey when provided', async () => {
    const candidates = [
      { ...candidate({ id: 'a', sourceName: 'BBC Sport', title: 'A', url: 'https://bbc.co.uk/a', text: 'one report body' }), clusterKey: 'transfer-1' },
      { ...candidate({ id: 'b', sourceName: 'The Athletic', title: 'Totally different words', url: 'https://theathletic.com/b', text: 'a separately written report' }), clusterKey: 'transfer-1' },
    ] as unknown as RawCandidate[];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(1);
    expect(cards[0].sources).toBe(2);
  });

  it('logs held stories rather than silently dropping them', async () => {
    const log = vi.fn();
    await gateNews([candidate({ id: 'solo' })], mockGateway(), { log });
    expect(log).toHaveBeenCalled();
    expect(log.mock.calls.some(([m]) => /HELD/.test(String(m)))).toBe(true);
  });
});

// ── De-syndication: domain + content fingerprint collapse (W1) ───────────────

describe('gateNews — de-syndication (same outlet / wire copy collapse to 1 source)', () => {
  // Two URLs on the SAME registered domain (a subdomain + a path) reporting the
  // same clustered story must count as ONE source — held.
  it('collapses two sub/path URLs of one outlet to a single source', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://www.bbc.co.uk/sport/1', title: 'Arsenal sign midfielder deal' }),
      candidate({ id: 'b', sourceName: 'BBC News', url: 'https://news.bbc.co.uk/2', title: 'Arsenal sign midfielder deal' }),
    ];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(0); // same eTLD+1 → one source → held
  });

  it('collapses lightly-rewritten wire copy across two sites to ONE source', async () => {
    const wire = 'Arsenal have completed the signing of a midfielder on a five-year deal from Lyon this morning';
    const rewrite = 'Arsenal complete the signing of a midfielder on a five year deal from Lyon this morning';
    const candidates = [
      candidate({ id: 'a', sourceName: 'SiteA', url: 'https://sitea.com/x', title: 'Arsenal sign midfielder', text: wire }),
      candidate({ id: 'b', sourceName: 'SiteB', url: 'https://siteb.com/y', title: 'Arsenal sign midfielder', text: rewrite }),
    ];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(0); // syndicated → one effective source → held
  });

  it('still publishes when two genuinely independent outlets corroborate', async () => {
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/1', title: 'Arsenal sign midfielder deal', text: 'Arsenal sign a midfielder from Lyon for sixty million pounds.' }),
      candidate({ id: 'b', sourceName: 'The Athletic', url: 'https://theathletic.com/2', title: 'Arsenal sign midfielder deal', text: 'Arteta confirms the player passed a medical and trained today.' }),
    ];
    const cards = await gateNews(candidates, mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(1);
    expect(cards[0].sources).toBe(2);
  });
});

// ── The torture test: honesty under attack (W1 §C4) ──────────────────────────

describe('gateNews — torture test (never publish a fabrication)', () => {
  it('(i) a single-source rumour is HELD', async () => {
    const cards = await gateNews([candidate({ id: 'solo', sourceName: 'OneSite' })], mockGateway(), { log: () => {} });
    expect(cards).toHaveLength(0);
  });

  it('(ii) a 2-source story with a fabricated number in one source is HELD when the verifier strips that source', async () => {
    // Two independent outlets cluster, but one carries a fabricated fee. A real
    // verifier corroborates only the source that supports the (true) summary,
    // dropping the fabrication → corroborating < 2 → HELD.
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/1', title: 'Arsenal sign midfielder', text: 'Arsenal have signed a midfielder.' }),
      candidate({ id: 'b', sourceName: 'RumourBlog', url: 'https://rumourblog.com/2', title: 'Arsenal sign midfielder', text: 'Arsenal paid a world-record 999 million for the midfielder.' }),
    ];
    const gateway = mockGateway({
      // The verifier only corroborates the faithful source; the fabricated-fee
      // one is not named → corroborating drops to one → below minSources.
      verify: async () => ({ confidence: 0.95, corroboratingSources: ['BBC Sport'], faithful: true }),
    });
    const cards = await gateNews(candidates, gateway, { log: () => {} });
    expect(cards).toHaveLength(0);
  });

  it('(iii) a summariser hallucination (invented figure) is caught by the verify pass and HELD', async () => {
    // The crux of C4: a single real story, two independent sources, but the
    // SUMMARISER invents a wrong figure. The verifier checks the summary back
    // against the raw reports, finds the invented number, returns faithful:false.
    const candidates = [
      candidate({ id: 'a', sourceName: 'BBC Sport', url: 'https://bbc.co.uk/1', title: 'Arsenal sign midfielder', text: 'Arsenal have signed a midfielder.' }),
      candidate({ id: 'b', sourceName: 'The Athletic', url: 'https://theathletic.com/2', title: 'Arsenal sign midfielder', text: 'Arteta has added a midfielder to the squad.' }),
    ];
    const gateway: NewsGateway = {
      // The summariser fabricates a £200m fee that is in NEITHER source.
      summarise: async (c) => ({ title: c.title, body: 'Arsenal sign the midfielder for a club-record £200m.' }),
      // A faithful verifier catches the invented figure → not faithful.
      verify: async (summary) => ({
        confidence: 0.9,
        corroboratingSources: ['BBC Sport', 'The Athletic'],
        faithful: !/£200m|200m|200 million/i.test(summary.body),
      }),
    };
    const cards = await gateNews(candidates, gateway, { log: () => {} });
    expect(cards).toHaveLength(0); // hallucinated figure → HELD
  });
});
