/**
 * Season data client — the Feed Protocol ladder for every editorial surface:
 *
 *   platform feed (GET /api/apps/cannon/feeds/<feed>)
 *     → last-good localStorage snapshot (the SDK caches each envelope)
 *       → bundled season seed (src/season/*.json, baked at build time)
 *
 * The hook reports provenance with the data: `asOf` (envelope updatedAt) and
 * `stale` (past the envelope's staleAfter, or seed-only), so screens can show
 * honest "as of" labels instead of silently lying about freshness.
 */
import { useEffect, useRef, useState } from 'react';
import { shippie } from '@shippie/sdk';
import type { FeedEnvelope } from '@shippie/sdk';
import type { ClubFeed, CodexFeed, FixturesFeed, GlossaryFeed, LoreFeed, MatchFeed, NewsFeed, NewsItem, Player, PlayerStory, SquadFeed } from './types';
import seedFixtures from '../season/fixtures.json';
import seedMatch from '../season/match.json';
import seedSquad from '../season/squad.json';
import seedNews from '../season/news.json';
import seedClub from '../season/club.json';
import seedCodex from '../season/codex.json';
import seedLore from '../season/lore.json';
import seedGlossary from '../season/glossary.json';

export const APP = 'cannon';

// Same-origin in production (the app document lives on shippie.app whether
// reached via cannon.shippie.app → /run/cannon or directly); the platform
// dev server in development.
if (import.meta.env.DEV) {
  shippie.feeds.configure({ origin: 'http://localhost:4101' });
} else if (typeof window !== 'undefined') {
  shippie.feeds.configure({ origin: window.location.origin });
}

export interface FeedState<T> {
  data: T;
  /** ISO timestamp of the snapshot, null when running on the bundled seed. */
  asOf: string | null;
  /** True when past staleAfter or when only the bundled seed is available. */
  stale: boolean;
  /** True once a live fetch has succeeded this session. */
  online: boolean;
}

interface SeedSpec<T> {
  feed: string;
  seed: T;
  mergeSeed?: (live: T, seed: T) => T;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
// Normalise a source identifier to a brand token.
// 'BBC' and 'bbc.co.uk' both → 'bbc' (domain-like strings have their dotted
// suffix stripped); plain names are just lowercased, so 'BBC Sport' → 'bbc sport'
// and 'Guardian' → 'guardian' (distinct brands stay distinct).
const normBrand = (source: string): string => source.toLowerCase().replace(/(\.\w+)+$/, '').trim();

/**
 * Stable dedup key for a headline: normalised title + brand so 'BBC' and
 * 'bbc.co.uk' collapse to the same token while 'BBC' and 'Guardian' stay
 * distinct. Shared by the news-feed dedup and the Today-report dedup so both
 * surfaces collapse the same duplicate headlines.
 */
export const headlineKey = (title: string, source: string): string =>
  `${norm(title)}::${normBrand(source)}`;

export function dedupeNewsItems(items: NewsItem[]): NewsItem[] {
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const it of items) {
    const key = headlineKey(it.title, it.source);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

function hasTodayDispatch(feed: NewsFeed): boolean {
  const today = feed.today;
  return Boolean(
    today &&
      typeof today === 'object' &&
      today.lead &&
      typeof today.lead.title === 'string' &&
      Array.isArray(today.lanes),
  );
}

function containsText(value: unknown, pattern: RegExp): boolean {
  return pattern.test(JSON.stringify(value).toLowerCase());
}

function hasVerifiedCardiffToday(feed: NewsFeed): boolean {
  return Boolean(feed.today && containsText(feed.today, /cardiff|principality/));
}

function hasStaleTodayPayload(feed: NewsFeed): boolean {
  return Boolean(feed.today && containsText(feed.today, /wembley/));
}

export function mergeNewsSeed(live: NewsFeed, seed: NewsFeed): NewsFeed {
  let result: NewsFeed;
  if (!seed.today) {
    result = live;
  } else if (!hasTodayDispatch(live)) {
    result = { ...live, today: seed.today };
  } else if (hasVerifiedCardiffToday(seed) && hasStaleTodayPayload(live)) {
    result = { ...seed, ...live, items: seed.items, today: seed.today };
  } else {
    result = live;
  }
  // Dedup items at the read site so every consumer receives a clean list.
  return { ...result, items: dedupeNewsItems(result.items) };
}

function isVerifiedFixtureSeed(feed: FixturesFeed): boolean {
  if (!/2026\/27/.test(feed.season)) return false;
  const shield = feed.fixtures.find((f) => f.id === 'cs-mci-2026-08-16');
  const firstLeague = feed.fixtures
    .filter((f) => f.comp === 'Premier League')
    .sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc))[0];
  return Boolean(
    shield &&
      /cardiff|principality|millennium/i.test(shield.ground ?? '') &&
      firstLeague?.id === 'pl-cov-2026-08-21' &&
      firstLeague.opponent === 'Coventry City' &&
      firstLeague.venue === 'H',
  );
}

function hasStaleFixturePayload(feed: FixturesFeed): boolean {
  if (!/2026\/27/.test(feed.season)) return false;
  const staleOpponents = new Set(['Fulham', 'Wolves', 'Leicester']);
  const staleIds = new Set([
    'pl-ful-2026-08-22',
    'pl-wol-2026-08-26',
    'pl-lei-2026-09-27',
    'ucl-psg-2026-09-24',
    'ucl-atm-2026-10-07',
  ]);
  const staleSeedRows = feed.fixtures.some(
    (fixture) =>
      staleIds.has(fixture.id) ||
      staleOpponents.has(fixture.opponent) ||
      (feed.provisional && Boolean(fixture.tv || fixture.opponentForm?.length)),
  );
  const shield = feed.fixtures.find((f) => f.id === 'cs-mci-2026-08-16');
  const staleShield = !shield || /wembley/i.test(shield.ground ?? '') || !/cardiff|principality|millennium/i.test(shield.ground ?? '');
  const firstLeague = feed.fixtures
    .filter((f) => f.comp === 'Premier League')
    .sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc))[0];
  const staleOpener =
    !firstLeague ||
    firstLeague.id !== 'pl-cov-2026-08-21' ||
    firstLeague.opponent !== 'Coventry City' ||
    firstLeague.venue !== 'H';
  return staleSeedRows || staleShield || staleOpener;
}

export function mergeFixturesSeed(live: FixturesFeed, seed: FixturesFeed): FixturesFeed {
  if (!isVerifiedFixtureSeed(seed) || !hasStaleFixturePayload(live)) return live;
  return {
    ...seed,
    ...live,
    fixtures: seed.fixtures,
    h2h: seed.h2h ?? {},
    provisional: seed.provisional,
  };
}

function mergePlayerStorySeed(live: PlayerStory | undefined, seed: PlayerStory | undefined): PlayerStory | undefined {
  if (!live) return seed;
  if (!seed) return live;
  return {
    ...seed,
    ...live,
    lede: live.lede || seed.lede,
    chapters: live.chapters?.length ? live.chapters : seed.chapters,
    timeline: live.timeline?.length ? live.timeline : seed.timeline,
    honours: live.honours?.length ? live.honours : seed.honours,
    terraceName: live.terraceName ?? seed.terraceName,
    factFile: {
      born: live.factFile?.born || seed.factFile.born,
      signed: live.factFile?.signed || seed.factFile.signed,
    },
  };
}

function stripSyntheticPlayerFields<T extends Player>(player: T): T {
  const {
    stats: _stats,
    seasons: _seasons,
    ratings: _ratings,
    form: _form,
    ...safe
  } = player;
  void _stats;
  void _seasons;
  void _ratings;
  void _form;
  return safe as T;
}

function mergeSquadSeed(live: SquadFeed, seed: SquadFeed): SquadFeed {
  const liveIds = new Set(live.players.map((p) => p.id));
  const seedById = new Map(seed.players.map((p) => [p.id, p]));
  const players = live.players.map((player) => {
    const seeded = seedById.get(player.id);
    if (!seeded) return stripSyntheticPlayerFields(player);
    return stripSyntheticPlayerFields({
      ...seeded,
      ...player,
      story: mergePlayerStorySeed(player.story, seeded.story),
      personId: player.personId ?? seeded.personId,
    });
  });
  for (const seeded of seed.players) {
    if (!liveIds.has(seeded.id)) players.push(stripSyntheticPlayerFields(seeded));
  }
  return { ...seed, ...live, players };
}

function hasPsgFinal(
  games: Array<{ opp?: string; comp?: string; stage?: string }> | undefined,
): boolean {
  return Boolean(games?.some((g) => /paris saint-germain/i.test(g.opp ?? '') && /final/i.test(`${g.stage ?? ''} ${g.comp ?? ''}`)));
}

function isVerifiedTitleSnapshot(lastSeason: ClubFeed['lastSeason']): boolean {
  return Boolean(
    lastSeason &&
      /2025\/26/.test(lastSeason.label) &&
      lastSeason.row.p === 38 &&
      lastSeason.row.w === 26 &&
      lastSeason.row.d === 7 &&
      lastSeason.row.l === 5 &&
      lastSeason.row.pts === 85,
  );
}

export function mergeClubSeed(live: ClubFeed, seed: ClubFeed): ClubFeed {
  if (!seed.lastSeason) return { ...seed, ...live };
  if (!live.lastSeason) return { ...seed, ...live, lastSeason: seed.lastSeason };
  const liveLastSeason = live.lastSeason;
  const seedLastSeason = seed.lastSeason;
  if (isVerifiedTitleSnapshot(seedLastSeason) && /2025\/26/.test(liveLastSeason.label)) {
    return {
      ...seed,
      ...live,
      // The current title table is a verified bundled snapshot. Do not let an
      // older platform/cache envelope reintroduce inflated points or scorers.
      lastSeason: seedLastSeason,
    };
  }
  const useSeedRunIn = hasPsgFinal(seedLastSeason.last10) && !hasPsgFinal(liveLastSeason.last10);
  const useSeedResults = hasPsgFinal(seedLastSeason.results) && !hasPsgFinal(liveLastSeason.results);
  return {
    ...seed,
    ...live,
    lastSeason: {
      ...seedLastSeason,
      ...liveLastSeason,
      last10: useSeedRunIn ? seedLastSeason.last10 : liveLastSeason.last10,
      results: useSeedResults ? seedLastSeason.results : liveLastSeason.results,
    },
  };
}

function isPsgFinalResult(result: MatchFeed['lastResult']): boolean {
  return Boolean(result && /paris saint-germain/i.test(result.opponent) && /champions league/i.test(result.comp ?? ''));
}

function isVerifiedCardiffMatch(match: MatchFeed): boolean {
  return Boolean(
    match.matchId === 'cs-mci-2026-08-16' &&
      match.opponent === 'Man City' &&
      /cardiff|principality|millennium/i.test(match.ground ?? '') &&
      match.timeTbc === true,
  );
}

function hasStaleMatchPayload(live: MatchFeed, seed: MatchFeed): boolean {
  if (!isVerifiedCardiffMatch(seed) || live.matchId !== seed.matchId) return false;
  return (
    /wembley/i.test(live.ground ?? '') ||
    !/cardiff|principality|millennium/i.test(live.ground ?? '') ||
    live.timeTbc !== seed.timeTbc ||
    live.kickoffUtc !== seed.kickoffUtc
  );
}

export function mergeMatchSeed(live: MatchFeed, seed: MatchFeed): MatchFeed {
  const current = hasStaleMatchPayload(live, seed)
    ? {
        ...live,
        matchId: seed.matchId,
        kickoffUtc: seed.kickoffUtc,
        timeTbc: seed.timeTbc,
        comp: seed.comp,
        opponent: seed.opponent,
        opponentShort: seed.opponentShort,
        venue: seed.venue,
        ground: seed.ground,
        tv: seed.tv ?? null,
        preview: seed.preview,
        vaultHook: seed.vaultHook,
        crowdRead: seed.crowdRead,
      }
    : live;
  return {
    ...seed,
    ...current,
    lastResult: isPsgFinalResult(seed.lastResult) && !isPsgFinalResult(live.lastResult)
      ? seed.lastResult
      : current.lastResult,
  };
}

export const FEEDS = {
  fixtures: { feed: 'fixtures', seed: seedFixtures as unknown as FixturesFeed, mergeSeed: mergeFixturesSeed },
  match: { feed: 'match-live', seed: seedMatch as unknown as MatchFeed, mergeSeed: mergeMatchSeed },
  squad: { feed: 'squad', seed: seedSquad as unknown as SquadFeed, mergeSeed: mergeSquadSeed },
  news: { feed: 'news', seed: seedNews as unknown as NewsFeed, mergeSeed: mergeNewsSeed },
  club: { feed: 'club', seed: seedClub as unknown as ClubFeed, mergeSeed: mergeClubSeed },
  codex: { feed: 'codex', seed: seedCodex as unknown as CodexFeed },
  lore: { feed: 'lore', seed: seedLore as unknown as LoreFeed },
  glossary: { feed: 'glossary', seed: seedGlossary as unknown as GlossaryFeed },
} as const;

function isStale(env: FeedEnvelope, nowMs: number): boolean {
  if (!env.staleAfter) return false;
  const t = Date.parse(env.staleAfter);
  return Number.isFinite(t) && nowMs > t;
}

function fromEnvelope<T>(env: FeedEnvelope<T> | null, spec: SeedSpec<T>, online: boolean): FeedState<T> {
  if (!env) return { data: spec.seed, asOf: null, stale: true, online: false };
  return {
    data: spec.mergeSeed ? spec.mergeSeed(env.payload, spec.seed) : env.payload,
    asOf: env.updatedAt,
    stale: isStale(env, Date.now()),
    online,
  };
}

const missingFeeds = new Set<string>();
const pendingRefreshes = new Map<string, Promise<FeedState<unknown>>>();

/** Synchronous best snapshot for first paint: cache if present, else seed. */
export function initialFeedState<T>(spec: SeedSpec<T>): FeedState<T> {
  try {
    const cached = shippie.feeds.cached(APP, spec.feed) as FeedEnvelope<T> | null;
    return fromEnvelope(cached, spec, false);
  } catch {
    return { data: spec.seed, asOf: null, stale: true, online: false };
  }
}

export async function refreshFeed<T>(spec: SeedSpec<T>): Promise<FeedState<T>> {
  if (missingFeeds.has(spec.feed)) return initialFeedState(spec);

  const pending = pendingRefreshes.get(spec.feed);
  if (pending) return pending as Promise<FeedState<T>>;

  const refresh = (async () => {
    try {
      const env = (await shippie.feeds.get(APP, spec.feed)) as FeedEnvelope<T> | null;
      if (env) return fromEnvelope(env, spec, true);
      missingFeeds.add(spec.feed);
    } catch {
      /* offline — initial state stands */
    } finally {
      pendingRefreshes.delete(spec.feed);
    }
    return initialFeedState(spec);
  })();

  pendingRefreshes.set(spec.feed, refresh as Promise<FeedState<unknown>>);
  return refresh;
}

export function resetFeedSessionState(): void {
  missingFeeds.clear();
  pendingRefreshes.clear();
}

export function isFeedMarkedMissing(feed: string): boolean {
  return missingFeeds.has(feed);
}

/**
 * React hook over the ladder. `pollMs` re-fetches on an interval — the Now
 * screen polls fast during a live match, everything else loads once.
 */
export function useFeed<T>(spec: SeedSpec<T>, pollMs?: number): FeedState<T> {
  const [state, setState] = useState<FeedState<T>>(() => initialFeedState(spec));
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      refreshFeed(spec).then((next) => {
        if (live.current) setState(next);
      });
    };
    tick();
    if (pollMs && pollMs > 0) timer = setInterval(tick, pollMs);
    return () => {
      live.current = false;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.feed, pollMs]);

  return state;
}

/** Compact "as of" label for stale badges: "as of 14:05" / "as of Sat 16 Aug". */
export function asOfLabel(asOf: string | null): string {
  if (!asOf) return 'Offline · saved copy';
  const t = Date.parse(asOf);
  if (!Number.isFinite(t)) return 'Saved copy';
  const d = new Date(t);
  const sameDay = new Date().toDateString() === d.toDateString();
  if (sameDay) {
    return `as of ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `as of ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`;
}
