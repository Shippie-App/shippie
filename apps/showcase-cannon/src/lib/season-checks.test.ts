import { describe, expect, it } from 'vitest';
import { runSeasonChecks, type SeasonIssue } from './season-checks';
import fixtures from '../season/fixtures.json';
import club from '../season/club.json';
import squad from '../season/squad.json';
import match from '../season/match.json';
import lore from '../season/lore.json';
import codex from '../season/codex.json';
import type { ClubFeed, CodexFeed, FixturesFeed, LoreEntry, LoreFeed, MatchFeed, SquadFeed } from './types';

const names = (i: SeasonIssue[]) => i.map((x) => x.check);

describe('runSeasonChecks — unit', () => {
  const baseClub = (): ClubFeed => ({
    lastSeason: {
      label: 'x',
      row: { p: 38, w: 28, d: 7, l: 3, pts: 91 },
      headline: 'x',
      headlineStats: [{ v: '89', l: 'Goals' }],
      last10: [],
      keyMetrics: [],
      scorers: { goals: [{ n: 'A', v: 20 }], assists: [{ n: 'A', v: 10 }] },
      results: [],
    },
    trophies: [],
  });
  const baseSquad = (): SquadFeed =>
    ({ season: '25/26', players: [{ name: 'A', stats: { apps: 38, goals: 20, assists: 10, rating: 8 } }] }) as unknown as SquadFeed;
  const baseFix = (): FixturesFeed => ({ season: '26/27', fixtures: [] });

  it('passes a consistent dataset', () => {
    expect(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: baseSquad() })).toEqual([]);
  });
  it('catches scorers out-scoring the team', () => {
    const c = baseClub();
    c.lastSeason!.scorers.goals = [{ n: 'A', v: 60 }, { n: 'B', v: 40 }];
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: c, squad: baseSquad() }))).toContain('scorers-exceed-team');
  });
  it('catches a record-implausible tally', () => {
    const c = baseClub();
    c.lastSeason!.headlineStats = [{ v: '120', l: 'Goals' }];
    c.lastSeason!.scorers.goals = [{ n: 'A', v: 40 }];
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: c, squad: baseSquad() }))).toContain('implausible-tally');
  });
  it('catches a cross-feed mismatch (club ≠ squad)', () => {
    const c = baseClub();
    c.lastSeason!.scorers.goals = [{ n: 'A', v: 15 }]; // squad says 20
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: c, squad: baseSquad() }))).toContain('cross-feed-mismatch');
  });
  it('catches table arithmetic + apps over games', () => {
    const c = baseClub();
    c.lastSeason!.row = { p: 38, w: 30, d: 7, l: 3, pts: 91 }; // 30+7+3=40≠38
    const s = baseSquad();
    s.players[0]!.stats!.apps = 45;
    const out = names(runSeasonChecks({ fixtures: baseFix(), club: c, squad: s }));
    expect(out).toContain('table-arithmetic');
    expect(out).toContain('apps-exceed-games');
  });
  it('catches a scheduled fixture carrying a score', () => {
    const f = baseFix();
    f.fixtures = [{ id: 'x', kickoffUtc: '2026-08-16T14:00:00Z', comp: 'PL', opponent: 'Z', opponentShort: 'Z', venue: 'H', status: 'scheduled', score: { home: 1, away: 0 } }];
    expect(names(runSeasonChecks({ fixtures: f, club: baseClub(), squad: baseSquad() }))).toContain('result-consistency');
  });
  it('catches stale 2026/27 fixture seeds and guessed broadcast/form fields', () => {
    const f: FixturesFeed = {
      season: '2026/27',
      provisional: true,
      fixtures: [
        { id: 'cs-mci-2026-08-16', kickoffUtc: '2026-08-16T12:00:00Z', comp: 'Community Shield', opponent: 'Man City', opponentShort: 'MCI', venue: 'N', ground: 'Wembley Stadium', status: 'scheduled', score: null },
        { id: 'pl-ful-2026-08-22', kickoffUtc: '2026-08-22T12:00:00Z', comp: 'Premier League', opponent: 'Fulham', opponentShort: 'FUL', venue: 'H', tv: 'Sky Sports', status: 'scheduled', score: null, opponentForm: ['W'] },
      ],
    };
    const out = names(runSeasonChecks({ fixtures: f, club: baseClub(), squad: baseSquad() }));
    expect(out).toContain('verified-fixtures');
  });
  it('catches bundled 2026/27 squad feeds that carry duplicated player stats', () => {
    const s = baseSquad();
    s.season = '2026/27';
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: s }))).toContain('squad-stat-source');
  });

  const ratedSquad = (ratings: Record<string, number>): SquadFeed =>
    ({
      season: '25/26',
      players: [{ name: 'A', stats: { apps: 38, goals: 20, assists: 10, rating: 8 }, ratings }],
    }) as unknown as SquadFeed;
  const GOOD = { overall: 87, pace: 86, shooting: 84, passing: 83, dribbling: 89, defending: 42, physical: 68 };

  it('passes valid tribute ratings', () => {
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: ratedSquad(GOOD) }))).not.toContain('player-ratings');
  });
  it('catches an out-of-range rating', () => {
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: ratedSquad({ ...GOOD, overall: 990 }) }))).toContain('player-ratings');
  });
  it('catches an overall far from the attribute mean', () => {
    // attrs average ~30 but overall claims 95 — a typo the audit must flag.
    const skew = { overall: 95, pace: 30, shooting: 30, passing: 30, dribbling: 30, defending: 30, physical: 30 };
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: ratedSquad(skew) }))).toContain('player-ratings');
  });

  // ── Season-by-season history audit (player-seasons) ──────────────────────
  const seasonSquad = (seasons: unknown[]): SquadFeed =>
    ({
      season: '25/26',
      players: [{ name: 'A', stats: { apps: 38, goals: 20, assists: 10, rating: 8 }, seasons }],
    }) as unknown as SquadFeed;

  it('passes a clean season log whose fiction row mirrors the headline', () => {
    const sq = seasonSquad([
      { season: '2025/26', apps: 38, goals: 20, assists: 10, fiction: true },
      { season: '2024/25', apps: 50, goals: 12, assists: 6 },
    ]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).not.toContain('player-seasons');
  });
  it('catches a verified title row that disagrees with the headline stat', () => {
    const sq = seasonSquad([{ season: '2025/26', apps: 30, goals: 20, assists: 10, fiction: true }]); // headline apps=38
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });
  it('reconciles the 2025/26 row even when a legacy fiction flag is omitted', () => {
    // No `fiction: true` — the reconciliation must key on the season, not the flag.
    const sq = seasonSquad([{ season: '2025/26', apps: 30, goals: 20, assists: 10 }]); // headline apps=38
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });
  it('does NOT reconcile an away 2025/26 row against the headline stat', () => {
    // The player spent the title season on loan: the row is `away` and the UI
    // shows a loan label, not Arsenal apps — so the headline-mismatch check
    // legitimately does not apply even though 30 ≠ headline 38.
    const sq = seasonSquad([
      { season: '2025/26', apps: 30, goals: 5, away: { label: 'On loan' } },
      { season: '2024/25', apps: 23, goals: 1 },
    ]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).not.toContain('player-seasons');
  });
  it('still reconciles a normal (non-away) 2025/26 row — regression', () => {
    const sq = seasonSquad([{ season: '2025/26', apps: 30, goals: 20, assists: 10, fiction: true }]); // headline apps=38
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });
  it('catches a malformed season string', () => {
    const sq = seasonSquad([{ season: '2024-25', apps: 50, goals: 12, assists: 6 }]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });
  it('catches a negative figure and an implausible app count', () => {
    const sqNeg = seasonSquad([{ season: '2024/25', apps: 40, goals: -1, assists: 6 }]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sqNeg }))).toContain('player-seasons');
    const sqApps = seasonSquad([{ season: '2024/25', apps: 90, goals: 1, assists: 1 }]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sqApps }))).toContain('player-seasons');
  });
  it('catches absurd goal-involvements versus appearances', () => {
    const sq = seasonSquad([{ season: '2024/25', apps: 2, goals: 5, assists: 3 }]); // 8 > 2*3
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });
  it('passes a keeper season log carrying optional clean sheets ≤ apps', () => {
    const sq = seasonSquad([
      { season: '2025/26', apps: 38, goals: 20, cleanSheets: 18, fiction: true },
      { season: '2023/24', apps: 41, goals: 0, cleanSheets: 16 },
    ]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).not.toContain('player-seasons');
  });
  it('catches clean sheets exceeding appearances', () => {
    const sq = seasonSquad([{ season: '2024/25', apps: 30, goals: 0, cleanSheets: 31 }]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });
  it('catches a negative clean-sheet figure', () => {
    const sq = seasonSquad([{ season: '2024/25', apps: 30, goals: 0, cleanSheets: -1 }]);
    expect(names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq }))).toContain('player-seasons');
  });

  // ── Arrival players (recent signings with no verified stat line) ─────────
  const arrivalSquad = (): SquadFeed =>
    ({
      season: '25/26',
      // The verified player A keeps a full stat line; the arrival carries only
      // identity + an arrival, NO stats / seasons / ratings — never fabricated.
      players: [
        { name: 'A', stats: { apps: 38, goals: 20, assists: 10, rating: 8 } },
        {
          id: 'newbie',
          num: 14,
          name: 'Newbie',
          full: 'New Bie',
          nat: 'SWE',
          pos: 'ST',
          group: 'Forwards',
          availability: 'fit',
          arrival: { year: '2025', from: 'Sporting CP' },
          note: 'Signed from Sporting CP in 2025.',
        },
      ],
    }) as unknown as SquadFeed;

  it('does not flag an arrival player with no stats / seasons / ratings', () => {
    const out = names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: arrivalSquad() }));
    expect(out).not.toContain('player-seasons');
    expect(out).not.toContain('player-ratings');
    expect(out).not.toContain('apps-exceed-games');
    expect(out).not.toContain('cross-feed-mismatch');
    expect(out).not.toContain('player-exceeds-team');
  });

  it('still reconciles the verified player alongside an arrival (regression)', () => {
    // The existing rich player must still be audited (and pass) even when an
    // arrival with no stats sits beside him in the same squad.
    const sq = arrivalSquad();
    expect(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: sq })).toEqual([]);
  });
});

describe('season corpus (the gate, in CI)', () => {
  it('the bundled season feeds are internally consistent', () => {
    const issues = runSeasonChecks({
      fixtures: fixtures as unknown as FixturesFeed,
      club: club as unknown as ClubFeed,
      squad: squad as unknown as SquadFeed,
      match: match as unknown as MatchFeed,
      codex: codex as unknown as CodexFeed,
    });
    expect(issues).toEqual([]);
  });

  it('every h2h connected-history entryId resolves to a real codex entry', () => {
    // The honesty gate for the match-detail "From the archive" chip: a dangling
    // link would be an invented connection. Run with the real codex corpus.
    const issues = runSeasonChecks({
      fixtures: fixtures as unknown as FixturesFeed,
      club: club as unknown as ClubFeed,
      squad: squad as unknown as SquadFeed,
      codex: codex as unknown as CodexFeed,
    });
    expect(issues.filter((i) => i.check === 'h2h-entry')).toEqual([]);
  });
});

describe('runSeasonChecks — h2h-entry honesty guard', () => {
  const baseClub = (): ClubFeed =>
    ({ lastSeason: null, trophies: [] }) as unknown as ClubFeed;
  const baseSquad = (): SquadFeed => ({ season: '25/26', players: [] }) as unknown as SquadFeed;
  const codexWith = (ids: string[]): CodexFeed =>
    ({ entries: ids.map((id) => ({ id })) }) as unknown as CodexFeed;
  const fixWithEntry = (entryId: string): FixturesFeed =>
    ({
      season: '26/27',
      fixtures: [],
      h2h: { Liverpool: { record: { w: 1, d: 0, l: 0 }, recent: [], insight: 'x', entryId } },
    }) as unknown as FixturesFeed;

  it('flags an entryId that does not resolve to a codex entry', () => {
    const out = runSeasonChecks({
      fixtures: fixWithEntry('season:does-not-exist'),
      club: baseClub(),
      squad: baseSquad(),
      codex: codexWith(['season:1988-89']),
    });
    expect(names(out)).toContain('h2h-entry');
  });

  it('passes when the entryId resolves', () => {
    const out = runSeasonChecks({
      fixtures: fixWithEntry('season:1988-89'),
      club: baseClub(),
      squad: baseSquad(),
      codex: codexWith(['season:1988-89']),
    });
    expect(names(out)).not.toContain('h2h-entry');
  });
});

describe('runSeasonChecks — last-result + prose drift safeguards', () => {
  const club = (): ClubFeed => ({
    lastSeason: {
      label: 'x', row: { p: 38, w: 28, d: 7, l: 3, pts: 91 }, headline: 'x',
      headlineStats: [{ v: '89', l: 'Goals' }], last10: [],
      keyMetrics: [], scorers: { goals: [{ n: 'A', v: 20 }], assists: [{ n: 'A', v: 10 }] },
      results: [{ opp: 'Aston Villa', score: '2–1', r: 'W', home: true, date: '24 May', xg: '2', shots: 10, poss: 60 }],
    },
    trophies: [],
  });
  const sq = (): SquadFeed =>
    ({ season: '25/26', players: [{ name: 'A', stats: { apps: 38, goals: 20, assists: 10, rating: 8 } }] }) as unknown as SquadFeed;
  const fix = (): FixturesFeed => ({ season: '26/27', fixtures: [] });
  const matchWith = (lr: object): MatchFeed =>
    ({ phase: 'idle', matchId: 'x', kickoffUtc: '2026-08-16T14:00:00Z', opponent: 'Z', score: null, minute: null, events: [], lastResult: lr }) as unknown as MatchFeed;

  it('passes when lastResult matches the most-recent result', () => {
    const m = matchWith({ matchId: 'v', opponent: 'Aston Villa', venue: 'H', score: { home: 2, away: 1 } });
    expect(names(runSeasonChecks({ fixtures: fix(), club: club(), squad: sq(), match: m }))).not.toContain('last-result');
  });
  it('catches a lastResult that contradicts the results (the Newcastle bug)', () => {
    const m = matchWith({ matchId: 'n', opponent: 'Newcastle', venue: 'H', score: { home: 2, away: 1 } });
    expect(names(runSeasonChecks({ fixtures: fix(), club: club(), squad: sq(), match: m }))).toContain('last-result');
  });
  it('catches prose that contradicts a stat (the timeline-drift bug)', () => {
    const s = sq();
    s.players[0]!.story = { lede: 'x', chapters: [{ title: 't', text: 'In the title season he made twenty-two assists.' }], timeline: [], honours: [], factFile: { born: 'x', signed: 'x' } } as never;
    expect(names(runSeasonChecks({ fixtures: fix(), club: club(), squad: s }))).toContain('prose-stat-drift');
  });
  it('ignores historical (non-title-season) numbers in prose', () => {
    const s = sq();
    s.players[0]!.story = { lede: 'x', chapters: [{ title: 't', text: 'He scored ten goals in his debut season at Ituano.' }], timeline: [], honours: [], factFile: { born: 'x', signed: 'x' } } as never;
    expect(names(runSeasonChecks({ fixtures: fix(), club: club(), squad: s }))).not.toContain('prose-stat-drift');
  });

  // The four verb-led / idiom patterns that used to evade the goals|assists-adjacent
  // regex. Headline stat is goals=20, assists=10 (from sq()).
  const proseChapter = (text: string): SquadFeed => {
    const s = sq();
    s.players[0]!.story = { lede: 'x', chapters: [{ title: 't', text }], timeline: [], honours: [], factFile: { born: 'x', signed: 'x' } } as never;
    return s;
  };
  it('catches "scored 21" (goal verb + bare digit) in the title season', () => {
    const out = names(runSeasonChecks({ fixtures: fix(), club: club(), squad: proseChapter('In the title season he scored 21, a career best.') }));
    expect(out).toContain('prose-stat-drift');
  });
  it('catches "scored eleven times" (bare-number times idiom) in the title season', () => {
    const out = names(runSeasonChecks({ fixtures: fix(), club: club(), squad: proseChapter('That season he scored eleven times from the bench.') }));
    expect(out).toContain('prose-stat-drift');
  });
  it('catches "delivered 12 goals" (goal verb + metric word) in the title season', () => {
    const out = names(runSeasonChecks({ fixtures: fix(), club: club(), squad: proseChapter('Through injury in the title season he delivered 12 goals.') }));
    expect(out).toContain('prose-stat-drift');
  });
  it('catches "scored three times" (bare-number times idiom) in the title season', () => {
    const out = names(runSeasonChecks({ fixtures: fix(), club: club(), squad: proseChapter('In the title season he scored three times and won the most duels.') }));
    expect(out).toContain('prose-stat-drift');
  });
  it('passes a goal verb that matches the headline ("scored 20")', () => {
    const out = names(runSeasonChecks({ fixtures: fix(), club: club(), squad: proseChapter('In the title season he scored 20 across the campaign.') }));
    expect(out).not.toContain('prose-stat-drift');
  });
  it('does not flag "added ten assists" against goals (assist phrase is not a goal verb)', () => {
    // assists headline is 10, so "added ten assists" reconciles and must not flag.
    const out = names(runSeasonChecks({ fixtures: fix(), club: club(), squad: proseChapter('In the title season he added ten assists for the front line.') }));
    expect(out).not.toContain('prose-stat-drift');
  });
});

// ── Lore guards (§4.2) ────────────────────────────────────────────────────────
describe('runSeasonChecks — lore guards', () => {
  const baseClub = (): ClubFeed => ({ trophies: [] });
  const baseSquad = (): SquadFeed => ({ season: '26/27', players: [] }) as unknown as SquadFeed;
  // A fixtures feed whose played fixture matches the synthetic lore entry below.
  const baseFix = (): FixturesFeed => ({
    season: '26/27',
    fixtures: [
      { id: 'pl-tot-2026-09-20', kickoffUtc: '2026-09-20T13:00:00Z', comp: 'Premier League', opponent: 'Spurs', opponentShort: 'TOT', venue: 'H', status: 'ft', score: { home: 4, away: 1 } },
    ],
  });

  const goodEntry = (): LoreEntry => ({
    matchId: 'pl-tot-2026-09-20',
    kind: 'match-lore',
    playedAt: '2026-09-20T13:00:00Z',
    opponent: 'Spurs',
    opponentShort: 'TOT',
    venue: 'H',
    comp: 'Premier League',
    result: { score: { home: 4, away: 1 }, r: 'W', events: [] },
    prediction: { counts: { W: 80, D: 15, L: 5 }, total: 100, called: 'W', correct: true, confidence: 80 },
    moodArc: {
      samples: [
        { t: 'pre', avg: 7, moods: { buzzing: 60, relieved: 5, anxious: 30, frustrated: 5 }, n: 100 },
        { t: 'ft', avg: 8, moods: { buzzing: 70, relieved: 10, anxious: 15, frustrated: 5 }, n: 200 },
      ],
      final: { avg: 8, dominant: 'buzzing', n: 200 },
    },
    standoutTakes: [{ id: 't1', handle: 'NorthBanker', text: 'Class.', up: 120 }],
    summary: 'Four-one.',
    takeCount: 50,
    verification: { status: 'verified', contentHash: 'fnv1a:x', rolledAt: '2026-09-20T15:05:00Z', checks: [] },
  });

  const withLore = (entries: LoreEntry[]) =>
    names(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: baseSquad(), lore: { entries } }));

  it('a consistent synthetic lore entry passes', () => {
    expect(runSeasonChecks({ fixtures: baseFix(), club: baseClub(), squad: baseSquad(), lore: { entries: [goodEntry()] } })).toEqual([]);
  });
  it('catches result drift against the fixture score', () => {
    const e = goodEntry();
    e.result.score = { home: 2, away: 2 };
    e.result.r = 'D';
    expect(withLore([e])).toContain('lore-result-drift');
  });
  it('catches a result letter that disagrees with venue+score', () => {
    const e = goodEntry();
    e.result.r = 'L'; // 4–1 at home is a W
    expect(withLore([e])).toContain('lore-result-drift');
  });
  it('catches broken prediction arithmetic', () => {
    const e = goodEntry();
    e.prediction.confidence = 99; // should be 80
    expect(withLore([e])).toContain('lore-prediction-arithmetic');
  });
  it('catches a called that is not the plurality', () => {
    const e = goodEntry();
    e.prediction.called = 'D'; // W is the plurality
    e.prediction.correct = false;
    expect(withLore([e])).toContain('lore-prediction-arithmetic');
  });
  it('catches mood splits that do not sum to ~100', () => {
    const e = goodEntry();
    e.moodArc.samples[1]!.moods = { buzzing: 10, relieved: 10, anxious: 10, frustrated: 10 };
    expect(withLore([e])).toContain('lore-mood-bounds');
  });
  it('catches an out-of-range avg', () => {
    const e = goodEntry();
    e.moodArc.samples[0]!.avg = 11;
    expect(withLore([e])).toContain('lore-mood-bounds');
  });
  it('catches more than five standout takes', () => {
    const e = goodEntry();
    e.standoutTakes = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, handle: 'h', text: 'x', up: 1 }));
    expect(withLore([e])).toContain('lore-standout-cap');
  });
  it('catches duplicate standout ids', () => {
    const e = goodEntry();
    e.standoutTakes = [{ id: 'dup', handle: 'h', text: 'x', up: 2 }, { id: 'dup', handle: 'h2', text: 'y', up: 1 }];
    expect(withLore([e])).toContain('lore-standout-cap');
  });
  it('isolates illustrative entries from the H2H aggregate', () => {
    const real = goodEntry();
    const demo = goodEntry();
    demo.matchId = 'demo';
    demo.illustrative = true;
    demo.result = { score: { home: 0, away: 3 }, r: 'L', events: [] };
    const out = withLore([real, demo]);
    expect(out).not.toContain('lore-h2h-consistency');
    expect(out).not.toContain('lore-illustrative-isolation');
  });
});

describe('lore corpus (the gate, in CI)', () => {
  it('the shipped lore seed is empty and passes', () => {
    expect((lore as unknown as LoreFeed).entries).toEqual([]);
    expect(
      runSeasonChecks({
        fixtures: fixtures as unknown as FixturesFeed,
        club: club as unknown as ClubFeed,
        squad: squad as unknown as SquadFeed,
        match: match as unknown as MatchFeed,
        lore: lore as unknown as LoreFeed,
      }),
    ).toEqual([]);
  });
});
