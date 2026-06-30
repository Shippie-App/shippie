import { shippie } from '@shippie/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isFeedMarkedMissing,
  mergeClubSeed,
  mergeFixturesSeed,
  mergeMatchSeed,
  mergeNewsSeed,
  refreshFeed,
  resetFeedSessionState,
} from './feeds';
import type { ClubFeed, FixturesFeed, MatchFeed, NewsFeed } from './types';

beforeEach(() => {
  resetFeedSessionState();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const verifiedSeed: ClubFeed = {
  trophies: [],
  lastSeason: {
    label: 'Premier League · 2025/26 · Champions',
    row: { p: 38, w: 26, d: 7, l: 5, pts: 85 },
    headline: 'First since 2004. The wait is over.',
    headlineStats: [
      { v: '85', l: 'Pts' },
      { v: '71', l: 'Goals' },
      { v: '19', l: 'Clean Sheets' },
      { v: '+44', l: 'Goal Difference' },
    ],
    last10: [],
    keyMetrics: [],
    scorers: {
      goals: [
        { n: 'Gyökeres', v: 14 },
        { n: 'Saka', v: 7 },
      ],
      assists: [],
    },
    results: [],
  },
};

describe('mergeClubSeed', () => {
  it('keeps the verified title table over stale live/cache club payloads', () => {
    const staleLive: ClubFeed = {
      trophies: [{ year: '2026', title: 'Premier League', note: 'stale endpoint', gold: true }],
      thisDay: { '05-24': { year: '2026', text: 'live extra' } },
      lastSeason: {
        label: 'Premier League · 2025/26 · Champions',
        row: { p: 38, w: 28, d: 7, l: 3, pts: 91 },
        headline: 'Twenty-two years. The wait is over.',
        headlineStats: [
          { v: '91', l: 'Points' },
          { v: '18', l: 'Clean sheets' },
        ],
        last10: [],
        keyMetrics: [],
        scorers: {
          goals: [
            { n: 'Havertz', v: 22 },
            { n: 'Saka', v: 18 },
          ],
          assists: [],
        },
        results: [],
      },
    };

    const merged = mergeClubSeed(staleLive, verifiedSeed);

    expect(merged.thisDay?.['05-24']?.text).toBe('live extra');
    expect(merged.lastSeason?.row.pts).toBe(85);
    expect(merged.lastSeason?.row.w).toBe(26);
    expect(merged.lastSeason?.headline).toBe('First since 2004. The wait is over.');
    expect(merged.lastSeason?.scorers.goals).toEqual([
      { n: 'Gyökeres', v: 14 },
      { n: 'Saka', v: 7 },
    ]);
  });
});

describe('mergeFixturesSeed', () => {
  it('keeps verified 2026/27 fixtures over stale live/cache fixture payloads', () => {
    const verifiedSeed: FixturesFeed = {
      season: '2026/27',
      provisional: true,
      h2h: {},
      fixtures: [
        {
          id: 'cs-mci-2026-08-16',
          kickoffUtc: '2026-08-16T12:00:00Z',
          timeTbc: true,
          comp: 'Community Shield',
          opponent: 'Man City',
          opponentShort: 'MCI',
          venue: 'N',
          ground: 'Principality Stadium, Cardiff',
          tv: null,
          status: 'scheduled',
          score: null,
        },
        {
          id: 'pl-cov-2026-08-21',
          kickoffUtc: '2026-08-21T12:00:00Z',
          timeTbc: true,
          comp: 'Premier League',
          opponent: 'Coventry City',
          opponentShort: 'COV',
          venue: 'H',
          ground: 'Emirates Stadium',
          tv: null,
          status: 'scheduled',
          score: null,
        },
      ],
    };
    const staleLive: FixturesFeed = {
      season: '2026/27',
      provisional: true,
      h2h: { Fulham: { record: { w: 0, d: 0, l: 0 }, recent: [], insight: 'stale' } },
      fixtures: [
        {
          id: 'cs-mci-2026-08-16',
          kickoffUtc: '2026-08-16T12:00:00Z',
          comp: 'Community Shield',
          opponent: 'Man City',
          opponentShort: 'MCI',
          venue: 'N',
          ground: 'Wembley Stadium',
          tv: null,
          status: 'scheduled',
          score: null,
        },
        {
          id: 'pl-ful-2026-08-22',
          kickoffUtc: '2026-08-22T12:00:00Z',
          comp: 'Premier League',
          opponent: 'Fulham',
          opponentShort: 'FUL',
          venue: 'H',
          ground: 'Emirates Stadium',
          tv: 'TNT Sports',
          status: 'scheduled',
          score: null,
        },
      ],
    };

    const merged = mergeFixturesSeed(staleLive, verifiedSeed);

    expect(merged.fixtures.map((fixture) => fixture.id)).toEqual([
      'cs-mci-2026-08-16',
      'pl-cov-2026-08-21',
    ]);
    expect(merged.fixtures[0]?.ground).toBe('Principality Stadium, Cardiff');
    expect(merged.fixtures[1]?.opponent).toBe('Coventry City');
    expect(merged.fixtures.some((fixture) => fixture.opponent === 'Fulham' || fixture.tv)).toBe(false);
    expect(Object.keys(merged.h2h ?? {})).toEqual([]);
    expect(merged.provisional).toBe(true);
  });
});

describe('mergeMatchSeed', () => {
  it('keeps verified Cardiff match metadata over stale Wembley match-live payloads', () => {
    const seed: MatchFeed = {
      phase: 'idle',
      matchId: 'cs-mci-2026-08-16',
      kickoffUtc: '2026-08-16T12:00:00Z',
      timeTbc: true,
      comp: 'Community Shield',
      opponent: 'Man City',
      opponentShort: 'MCI',
      venue: 'N',
      ground: 'Principality Stadium, Cardiff',
      tv: null,
      score: null,
      minute: null,
      events: [],
      lineups: null,
      preview: null,
      vaultHook: { text: 'Community Shield in Cardiff, then Coventry.', entryId: 'trophy:pl-2025-26' },
      crowdRead: 'Cardiff first, Coventry next.',
      lastResult: null,
    };
    const staleLive: MatchFeed = {
      ...seed,
      phase: 'live',
      kickoffUtc: '2026-08-16T14:00:00Z',
      timeTbc: false,
      ground: 'Wembley Stadium',
      tv: 'Sky Sports',
      score: { home: 1, away: 0 },
      minute: 18,
      events: [{ min: 18, type: 'goal', player: 'Arsenal', ours: true }],
      crowdRead: 'Old Wembley copy.',
    };

    const merged = mergeMatchSeed(staleLive, seed);

    expect(merged.phase).toBe('live');
    expect(merged.score).toEqual({ home: 1, away: 0 });
    expect(merged.events).toHaveLength(1);
    expect(merged.kickoffUtc).toBe('2026-08-16T12:00:00Z');
    expect(merged.timeTbc).toBe(true);
    expect(merged.ground).toBe('Principality Stadium, Cardiff');
    expect(merged.tv).toBeNull();
    expect(merged.crowdRead).toBe('Cardiff first, Coventry next.');
  });
});

describe('mergeNewsSeed', () => {
  it('keeps verified Cardiff Today copy over stale Wembley dispatches', () => {
    const seed: NewsFeed = {
      items: [
        {
          id: 'news-2026-03-23-shield-cardiff',
          title: 'Community Shield date and Cardiff venue confirmed',
          summary: 'The 2026 Community Shield is listed for the Principality Stadium in Cardiff.',
          url: 'https://www.thefa.com/competitions/the-fa-community-shield',
          source: 'The FA',
          publishedAt: '2026-03-23T09:00:00Z',
        },
      ],
      today: {
        id: 'today-2026-06-25',
        date: '2026-06-25',
        updatedAt: '2026-06-25T08:30:00Z',
        lead: {
          id: 'today-lead-fixtures',
          category: 'lead',
          title: 'Coventry first, Cardiff before it',
          summary: 'The title defence opens after the Community Shield trip to Cardiff.',
          body: 'The Community Shield against Manchester City is listed for the Principality Stadium in Cardiff.',
          certainty: 'official',
          source: 'Premier League + The FA',
          sources: 2,
          publishedAt: '2026-06-25T08:30:00Z',
          discussionRoom: 'match',
        },
        lanes: [],
      },
    };
    const staleLive: NewsFeed = {
      items: [
        {
          id: 'news-old-shield',
          title: 'Community Shield date confirmed',
          summary: 'City at Wembley is the season curtain-raiser.',
          url: 'https://example.invalid',
          source: 'Old feed',
          publishedAt: '2026-06-20T09:00:00Z',
        },
      ],
      today: {
        id: 'today-old',
        date: '2026-06-25',
        updatedAt: '2026-06-25T07:30:00Z',
        lead: {
          id: 'today-lead-old',
          category: 'lead',
          title: 'Community Shield date confirmed: City at Wembley',
          summary: 'The season curtain-raiser is set for Wembley Stadium.',
          certainty: 'official',
          source: 'Old feed',
          publishedAt: '2026-06-25T07:30:00Z',
          discussionRoom: 'match',
        },
        lanes: [],
      },
    };

    const merged = mergeNewsSeed(staleLive, seed);

    expect(merged.today?.lead.title).toBe('Coventry first, Cardiff before it');
    expect(JSON.stringify(merged)).toContain('Cardiff');
    expect(JSON.stringify(merged)).not.toContain('Wembley');
    expect(merged.items).toEqual(seed.items);
  });
});

describe('refreshFeed', () => {
  it('dedupes a missing optional feed after the first empty response', async () => {
    const get = vi.spyOn(shippie.feeds, 'get').mockResolvedValue(null);
    vi.spyOn(shippie.feeds, 'cached').mockReturnValue(null);
    const spec = { feed: 'lore', seed: { entries: [] } };

    const [first, second] = await Promise.all([refreshFeed(spec), refreshFeed(spec)]);
    await refreshFeed(spec);

    expect(get).toHaveBeenCalledTimes(1);
    expect(isFeedMarkedMissing('lore')).toBe(true);
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      data: { entries: [] },
      online: false,
      stale: true,
    });
  });
});
