import { describe, expect, it } from 'vitest';
import { validateFeedPayload, isKnownSchema } from './schemas';

describe('validateFeedPayload', () => {
  it('accepts a valid golazo.scores.v1 payload', () => {
    const payload = {
      updatedAt: '2026-06-13T18:00:00Z',
      news: [{ at: '2026-06-13T18:00:00Z', text: 'England lead late.' }],
      live: [{ matchId: 'm1', home: 'ENG', away: 'FRA', homeGoals: 1, awayGoals: 0, minute: "78'", status: 'live' }],
      results: { groups: { A: ['ENG', 'FRA', 'USA', 'JPN'] }, knockout: { 'R32-0': 'ENG' }, topScorer: 'ENG' },
    };
    expect(validateFeedPayload('golazo.scores.v1', payload)).toEqual([]);
  });

  it('rejects scores with a bad status or missing matchId', () => {
    const bad = { live: [{ matchId: '', home: 'ENG', away: 'FRA', homeGoals: 0, awayGoals: 0, status: 'paused' }] };
    const errors = validateFeedPayload('golazo.scores.v1', bad);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects scores where live is not an array', () => {
    expect(validateFeedPayload('golazo.scores.v1', { live: {} }).length).toBeGreaterThan(0);
  });

  it('rejects malformed Golazo publish snapshots before they reach users', () => {
    const errors = validateFeedPayload('golazo.scores.v1', {
      updatedAt: 'soon',
      news: [{ text: '' }],
      live: [{ matchId: 'm1', home: 'ENG', away: '', homeGoals: -1, awayGoals: '0', minute: 90, status: 'ft' }],
      results: { groups: { A: ['ENG', 1] }, knockout: { 'R32-0': '' }, topScorer: '' },
    });
    expect(errors).toEqual(expect.arrayContaining([
      '`updatedAt` must be an ISO timestamp',
      'news[0].text required',
      'live[0].away required',
      'live[0].homeGoals must be a non-negative number',
      'live[0].awayGoals must be a non-negative number',
      'live[0].minute must be a string when present',
      '`results.groups.A` must be an array of team ids',
      '`results.knockout.R32-0` must be a non-empty string',
      '`results.topScorer` must be a non-empty string when present',
    ]));
  });

  it('accepts golazo.results.v1 with object groups/knockout', () => {
    expect(validateFeedPayload('golazo.results.v1', { groups: {}, knockout: {} })).toEqual([]);
  });

  it('rejects an unknown schema', () => {
    expect(validateFeedPayload('mystery.v9', {})).toEqual(['unknown dataSchema: mystery.v9']);
  });

  it('lets the *.raw.v1 escape hatch pass any object or array', () => {
    expect(validateFeedPayload('anything.raw.v1', { x: 1 })).toEqual([]);
    expect(validateFeedPayload('anything.raw.v1', [1, 2, 3])).toEqual([]);
    expect(validateFeedPayload('anything.raw.v1', 'nope').length).toBeGreaterThan(0);
  });
});

describe('isKnownSchema', () => {
  it('knows registered + raw schemas', () => {
    expect(isKnownSchema('golazo.scores.v1')).toBe(true);
    expect(isKnownSchema('foo.raw.v1')).toBe(true);
    expect(isKnownSchema('foo.v1')).toBe(false);
  });
});

describe('cannon feed schemas', () => {
  const fixture = {
    id: 'pl-che-2026-08-30', kickoffUtc: '2026-08-30T15:30:00Z', comp: 'Premier League',
    opponent: 'Chelsea', opponentShort: 'CHE', venue: 'H', ground: 'Emirates Stadium',
    tv: null, status: 'scheduled', score: null, difficulty: 'hard',
  };

  it('accepts a valid cannon.fixtures.v1 payload', () => {
    expect(validateFeedPayload('cannon.fixtures.v1', { season: '2026/27', fixtures: [fixture], h2h: {} })).toEqual([]);
  });

  it('rejects fixtures with bad venue, id shape, or kickoff', () => {
    const errors = validateFeedPayload('cannon.fixtures.v1', {
      season: '2026/27',
      fixtures: [{ ...fixture, venue: 'X' }, { ...fixture, id: 'NOT VALID!' }, { ...fixture, kickoffUtc: 'tomorrow' }],
    });
    expect(errors).toHaveLength(3);
  });

  it('accepts cannon.match.v1 through the phase machine', () => {
    const base = { matchId: 'cs-mci-2026-08-16', kickoffUtc: '2026-08-16T14:00:00Z', opponent: 'Man City' };
    for (const phase of ['idle', 'pre', 'live', 'ht', 'ft']) {
      expect(validateFeedPayload('cannon.match.v1', { ...base, phase, score: { home: 1, away: 0 }, events: [{ min: 12, type: 'goal', player: 'Saka' }] })).toEqual([]);
    }
    expect(validateFeedPayload('cannon.match.v1', { ...base, phase: 'et' }).length).toBeGreaterThan(0);
    expect(validateFeedPayload('cannon.match.v1', { ...base, phase: 'live', score: { home: 'one' } }).length).toBeGreaterThan(0);
  });

  it('accepts cannon.squad.v1 and rejects bad availability', () => {
    const player = {
      id: 'saka', num: 7, name: 'Saka', full: 'Bukayo Saka', nat: 'ENG', pos: 'RW', group: 'Forwards',
      availability: 'fit', availabilityNote: null, stats: { apps: 37, goals: 24, assists: 18, rating: 8.4 }, form: ['W'],
    };
    expect(validateFeedPayload('cannon.squad.v1', { players: [player] })).toEqual([]);
    expect(validateFeedPayload('cannon.squad.v1', { players: [{ ...player, availability: 'benched' }] })).toHaveLength(1);
  });

  it('cannon.news.v1 requires an own-words summary; url is optional (legacy link still valid)', () => {
    const item = { id: 'n1', title: 'T', summary: 'S', url: 'https://example.com/x', source: 'BBC Sport', publishedAt: '2026-06-10T09:00:00Z' };
    // Legacy card WITH a url still validates (backward compat).
    expect(validateFeedPayload('cannon.news.v1', { items: [item] })).toEqual([]);
    // A bad (non-http) url is still rejected when present.
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...item, url: 'javascript:alert(1)' }] })).toHaveLength(1);
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...item, summary: '' }] })).toHaveLength(1);
    // A summary card with NO url validates (the summary is the content).
    const { url, ...noUrl } = item; void url;
    expect(validateFeedPayload('cannon.news.v1', { items: [noUrl] })).toEqual([]);
  });

  it('cannon.news.v1 enforces the verified-card provenance contract (sources >= 2)', () => {
    const base = { id: 'v1', title: 'T', summary: 'S', source: 'BBC Sport', publishedAt: '2026-06-10T09:00:00Z' };
    // Verified, no url, sources >= 2 → valid (the gate's output shape).
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...base, verified: true, sources: 3 }] })).toEqual([]);
    // Reported, model-checked one-source cards are valid, but they are not verified.
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...base, verified: false, sources: 1 }] })).toEqual([]);
    // Verified but sources < 2 → rejected (the gate's contract).
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...base, verified: true, sources: 1 }] })).toHaveLength(1);
    // Verified with no sources field at all → rejected.
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...base, verified: true }] })).toHaveLength(1);
    // A bad sources type is rejected.
    expect(validateFeedPayload('cannon.news.v1', { items: [{ ...base, sources: -1 }] })).toHaveLength(1);
  });

  it('cannon.club.v1 wants trophies + MM-DD thisDay map', () => {
    expect(validateFeedPayload('cannon.club.v1', { trophies: [], thisDay: { '06-09': { year: '2004', text: 'Invincibles' } } })).toEqual([]);
    expect(validateFeedPayload('cannon.club.v1', { trophies: 'lots', thisDay: [] })).toHaveLength(2);
  });

  it('cannon.glossary.v1 accepts the bundled seed shape and demands verified terms', () => {
    const term = { term: 'The Invincibles', short: 'Unbeaten 2003/04 side.', body: 'Arsenal went a whole league season unbeaten.', verified: true };
    expect(validateFeedPayload('cannon.glossary.v1', { terms: [term] })).toEqual([]);
    // An unverified term must be rejected — nothing publishes unvetted.
    expect(validateFeedPayload('cannon.glossary.v1', { terms: [{ ...term, verified: false }] })).toHaveLength(1);
    // Missing the plain-English short / body are each errors.
    expect(validateFeedPayload('cannon.glossary.v1', { terms: [{ ...term, short: '', body: '' }] })).toHaveLength(2);
    // terms must be an array.
    expect(validateFeedPayload('cannon.glossary.v1', { terms: {} })).toHaveLength(1);
  });
});

import { codexContentHash } from './codex-hash';

describe('cannon.codex.v1', () => {
  const e = () => {
    const authored = {
      id: 'trophy:t', kind: 'trophy', continuity: 'historical', title: 'T', lede: 'L',
      chapters: [], timeline: [], facts: [], links: [], tags: [], claims: [],
    };
    return { ...authored, verification: { status: 'verified', contentHash: codexContentHash(authored), checks: [] } };
  };
  it('accepts a verified entry whose hash recomputes', () => {
    expect(validateFeedPayload('cannon.codex.v1', { entries: [e()] })).toEqual([]);
  });
  it('rejects a bad continuity', () => {
    const x = e(); x.continuity = 'made-up';
    expect(validateFeedPayload('cannon.codex.v1', { entries: [x] }).length).toBeGreaterThan(0);
  });
  it('rejects verified status whose hash does NOT recompute (hand-stamped)', () => {
    const x = e(); x.lede = 'tampered after stamping';
    expect(validateFeedPayload('cannon.codex.v1', { entries: [x] }).some((m) => /hash/i.test(m))).toBe(true);
  });
  it('rejects an entry with no verification block', () => {
    const { verification, ...bare } = e(); void verification;
    expect(validateFeedPayload('cannon.codex.v1', { entries: [bare] }).length).toBeGreaterThan(0);
  });
});
