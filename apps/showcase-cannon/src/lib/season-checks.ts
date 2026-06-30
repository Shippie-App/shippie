/**
 * Season data audit — deterministic internal-consistency checks across the
 * live-season feeds (fixtures, club, squad, match). The codex has its own
 * verification gate; this is the equivalent truth-guard for the season data:
 * numbers that should reconcile must reconcile, and nothing implausible slips
 * through. Pure — runs in vitest (CI) and could run server-side at publish.
 *
 * It guards the bundled season feeds against stale or inflated claims. Current
 * title-season facts are checked against a verified snapshot, while the broader
 * guards prove the data is internally TRUE: top scorers can't out-score the team,
 * a player can't appear more than the games played, cross-feed tallies agree,
 * and the league table arithmetic holds.
 */
import type { ClubFeed, CodexFeed, FixturesFeed, LoreFeed, Mood, MatchFeed, SeasonStat, SquadFeed } from './types';
import { aggregateH2H } from './lore';

export interface SeasonIssue {
  check:
    | 'table-arithmetic'
    | 'scorers-exceed-team'
    | 'player-exceeds-team'
    | 'cross-feed-mismatch'
    | 'apps-exceed-games'
    | 'implausible-tally'
    | 'fixture-shape'
    | 'result-consistency'
    | 'h2h-entry'
    | 'last-result'
    | 'prose-stat-drift'
    | 'player-ratings'
    | 'player-seasons'
    | 'lore-result-drift'
    | 'lore-prediction-arithmetic'
    | 'lore-mood-bounds'
    | 'lore-standout-cap'
    | 'lore-h2h-consistency'
    | 'lore-illustrative-isolation'
    | 'verified-title-season'
    | 'verified-fixtures'
    | 'squad-stat-source';
  message: string;
}

const LORE_MOODS: Mood[] = ['buzzing', 'relieved', 'anxious', 'frustrated'];

/** Result letter derived from venue + score, Arsenal's perspective (spec §1.2). */
function deriveResultLetter(venue: 'H' | 'A' | 'N', score: { home: number; away: number }): 'W' | 'D' | 'L' {
  // Home/neutral: we are the home side; away: we are the away side.
  const ours = venue === 'A' ? score.away : score.home;
  const theirs = venue === 'A' ? score.home : score.away;
  if (ours > theirs) return 'W';
  if (ours < theirs) return 'L';
  return 'D';
}

/** Strict plurality of the prediction counts — null on a tie or zero (spec §1.2). */
function plurality(counts: Record<'W' | 'D' | 'L', number>): 'W' | 'D' | 'L' | null {
  const entries = (['W', 'D', 'L'] as const).map((k) => [k, counts[k]] as const);
  const max = Math.max(...entries.map(([, v]) => v));
  if (max === 0) return null;
  const top = entries.filter(([, v]) => v === max);
  return top.length === 1 ? top[0]![0] : null;
}

/**
 * Lore guards (spec §4.2): the archived sentiment must reconcile with the match
 * feed, the arithmetic must recompute, sample data can never masquerade as real,
 * and the derived H2H must equal the sum of its entries.
 */
function runLoreChecks(lore: LoreFeed, fixtures: FixturesFeed): SeasonIssue[] {
  const issues: SeasonIssue[] = [];
  const fixtureById = new Map(fixtures.fixtures.map((f) => [f.id, f]));

  for (const e of lore.entries) {
    // lore-result-drift — archived stats == the match feed.
    const fx = fixtureById.get(e.matchId);
    if (fx) {
      if (!fx.score || fx.score.home !== e.result.score.home || fx.score.away !== e.result.score.away) {
        issues.push({
          check: 'lore-result-drift',
          message: `${e.matchId}: lore score ${e.result.score.home}–${e.result.score.away} ≠ fixture ${fx.score ? `${fx.score.home}–${fx.score.away}` : 'no score'}`,
        });
      }
    }
    const expectedR = deriveResultLetter(e.venue, e.result.score);
    if (e.result.r !== expectedR) {
      issues.push({
        check: 'lore-result-drift',
        message: `${e.matchId}: result.r ${e.result.r} ≠ derived ${expectedR} from venue ${e.venue} + score`,
      });
    }

    // lore-prediction-arithmetic.
    const { counts, total, called, correct, confidence } = e.prediction;
    const sum = counts.W + counts.D + counts.L;
    if (total !== sum) {
      issues.push({ check: 'lore-prediction-arithmetic', message: `${e.matchId}: total ${total} ≠ W+D+L ${sum}` });
    }
    const expectedConf = total === 0 ? null : Math.round((counts.W / total) * 100);
    if (confidence !== expectedConf) {
      issues.push({
        check: 'lore-prediction-arithmetic',
        message: `${e.matchId}: confidence ${confidence} ≠ ${expectedConf}`,
      });
    }
    const expectedCalled = plurality(counts);
    if (called !== expectedCalled) {
      issues.push({
        check: 'lore-prediction-arithmetic',
        message: `${e.matchId}: called ${called} ≠ plurality ${expectedCalled}`,
      });
    }
    const expectedCorrect = called === null ? null : called === e.result.r;
    if (correct !== expectedCorrect) {
      issues.push({
        check: 'lore-prediction-arithmetic',
        message: `${e.matchId}: correct ${correct} ≠ ${expectedCorrect}`,
      });
    }

    // lore-mood-bounds.
    for (const s of e.moodArc.samples) {
      if (s.n < 0) issues.push({ check: 'lore-mood-bounds', message: `${e.matchId} ${s.t}: n ${s.n} < 0` });
      if (s.avg < 1 || s.avg > 10) {
        issues.push({ check: 'lore-mood-bounds', message: `${e.matchId} ${s.t}: avg ${s.avg} out of [1,10]` });
      }
      const moodSum = LORE_MOODS.reduce((a, m) => a + (s.moods[m] ?? 0), 0);
      const ok = s.n === 0 ? moodSum === 0 : Math.abs(moodSum - 100) <= 1;
      if (!ok) {
        issues.push({ check: 'lore-mood-bounds', message: `${e.matchId} ${s.t}: moods sum ${moodSum} (n=${s.n})` });
      }
    }

    // lore-standout-cap.
    if (e.standoutTakes.length > 5) {
      issues.push({ check: 'lore-standout-cap', message: `${e.matchId}: ${e.standoutTakes.length} standout takes > 5` });
    }
    const ids = new Set<string>();
    for (const t of e.standoutTakes) {
      if (!t.text || !t.handle || typeof t.up !== 'number') {
        issues.push({ check: 'lore-standout-cap', message: `${e.matchId}: standout take ${t.id} missing text/handle/up` });
      }
      if (ids.has(t.id)) {
        issues.push({ check: 'lore-standout-cap', message: `${e.matchId}: duplicate standout id ${t.id}` });
      }
      ids.add(t.id);
    }
  }

  // lore-h2h-consistency — aggregateH2H W/D/L equals the count of non-illustrative
  // entries by r per opponent. This is also the teeth for illustrative-isolation:
  // an illustrative entry counted by the aggregate would make these disagree.
  const opponents = [...new Set(lore.entries.map((e) => e.opponent))];
  for (const opp of opponents) {
    const real = lore.entries.filter((e) => !e.illustrative && e.opponent === opp);
    const expected = { w: 0, d: 0, l: 0 };
    for (const e of real) {
      if (e.result.r === 'W') expected.w += 1;
      else if (e.result.r === 'D') expected.d += 1;
      else expected.l += 1;
    }
    const agg = aggregateH2H(lore.entries, opp);
    if (agg.record.w !== expected.w || agg.record.d !== expected.d || agg.record.l !== expected.l) {
      issues.push({
        check: 'lore-h2h-consistency',
        message: `${opp}: H2H ${agg.record.w}/${agg.record.d}/${agg.record.l} ≠ counted ${expected.w}/${expected.d}/${expected.l}`,
      });
    }
    // lore-illustrative-isolation — if any illustrative entry for this opponent
    // leaked into the aggregate's n, flag it explicitly (the shipped-seed-has-zero
    // assertion lives in the corpus test).
    const realCount = real.length;
    if (agg.n !== realCount) {
      issues.push({
        check: 'lore-illustrative-isolation',
        message: `${opp}: aggregate n ${agg.n} ≠ non-illustrative count ${realCount}`,
      });
    }
  }

  return issues;
}

/** Tribute-card ratings must be sane: 1–99, and overall near the attribute mean. */
const RATING_ATTRS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical'] as const;
const OVERALL_BAND = 25;

/** Word-numbers used in the programme prose, so "fourteen assists" is checkable. */
const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, 'twenty-one': 21, 'twenty-two': 22, 'twenty-three': 23,
  'twenty-four': 24, 'twenty-five': 25, 'twenty-six': 26, 'thirty-six': 36,
};
const NUM = `(\\d+|${Object.keys(WORD_NUM).join('|')})`;
const toNum = (s: string): number => (/^\d+$/.test(s) ? Number(s) : (WORD_NUM[s.toLowerCase()] ?? NaN));

/** Verbs that introduce a goal tally in football prose ("scored 21", "delivered
 *  12 goals", "added eleven", "netted twice"). Goal-attributing verbs map a bare
 *  number to GOALS; "added"/"laid on"/"created" lean assists but only when the
 *  metric word follows, so they're handled by the metric-word pass instead. */
const GOAL_VERBS = ['scored', 'netted', 'delivered', 'got', 'notched', 'bagged', 'hit', 'struck'];

/** Scan a player's story prose for goal/assist claims that contradict the
 *  structured stat — the guard that catches prose drift (e.g. a timeline still
 *  saying "twenty-two assists" after the stat dropped to 14, or a chapter that
 *  "scored 21" when the headline is 14). It catches three shapes:
 *    1. "<n> (league) goals|assists"  — number adjacent to the metric word;
 *    2. "scored|netted|delivered|… <n>" — a goal verb leading a bare number;
 *    3. "<n> times" / "scored … <n> times" — bare-number goal idiom.
 *  All are gated to the title-season context so career/history lines pass. */
function proseStatDrift(name: string, prose: string, stat: { goals: number; assists: number }): SeasonIssue[] {
  const out: SeasonIssue[] = [];
  const seen = new Set<string>();
  const aboutTitleSeasonAt = (index: number): boolean => {
    const ctx = prose.slice(Math.max(0, index - 60), index + 60).toLowerCase();
    return /title|2025\/26|champion|the season|that season/.test(ctx);
  };
  const flag = (match: string, index: number, metric: 'goals' | 'assists', claimed: number): void => {
    if (!Number.isFinite(claimed) || claimed === stat[metric]) return;
    if (!aboutTitleSeasonAt(index)) return;
    const key = `${metric}:${index}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ check: 'prose-stat-drift', message: `${name}: prose "${match.trim()}" ≠ stat ${metric} ${stat[metric]}` });
  };

  // 1. Number adjacent to the metric word ("21 goals", "eleven assists").
  for (const metric of ['goals', 'assists'] as const) {
    const re = new RegExp(`${NUM}\\s+(?:league\\s+)?${metric}\\b`, 'gi');
    for (const m of prose.matchAll(re)) flag(m[0]!, m.index!, metric, toNum(m[1]!));
  }

  // 2. A goal verb leading a bare number ("scored 21", "delivered 12", "added eleven").
  //    These attribute to GOALS — "scored 21 goals" is also caught by pass 1 but
  //    the seen-set dedupes on metric+index so it isn't double-flagged.
  const verbRe = new RegExp(`\\b(?:${GOAL_VERBS.join('|')}|added)\\s+(?:in\\s+)?${NUM}\\b`, 'gi');
  for (const m of prose.matchAll(verbRe)) {
    // Skip when the number is immediately the start of an "assists" phrase
    // (e.g. "added eleven assists") — pass 1 handles that against assists.
    const tail = prose.slice(m.index! + m[0]!.length, m.index! + m[0]!.length + 12).toLowerCase();
    if (/^\s*assists?\b/.test(tail)) continue;
    flag(m[0]!, m.index!, 'goals', toNum(m[1]!));
  }

  // 3. The goal idiom "scored|netted|… <n> times" ("scored eleven times",
  //    "scored three times"). A goal verb MUST lead it — bare "<n> times"
  //    ("won it four times", "four times a champion") is not a goal claim.
  const timesRe = new RegExp(`\\b(?:${GOAL_VERBS.join('|')})\\s+${NUM}\\s+times\\b`, 'gi');
  for (const m of prose.matchAll(timesRe)) flag(m[0]!, m.index!, 'goals', toNum(m[1]!));

  return out;
}

/** Plausible single-season appearance ceiling across all competitions — PL (38)
 *  + the deep cup/Europe runs a title side makes. Anything above this is almost
 *  certainly a duplicated or mistyped figure. */
const PLAUSIBLE_MAX_SEASON_APPS = 65;
const SEASON_RE = /^\d{4}\/\d{2}$/;
/** The verified title season — legacy player season rows must mirror headline stats. */
const TITLE_SEASON = '2025/26';
const VERIFIED_TITLE_ROW = { p: 38, w: 26, d: 7, l: 5, pts: 85 };
const VERIFIED_TITLE_HEADLINES = new Map([
  ['pts', '85'],
  ['goals', '71'],
  ['clean sheets', '19'],
  ['goal difference', '+44'],
]);
const VERIFIED_TITLE_SCORERS = new Map<string, number>(
  [
    ['gyokeres', 14],
    ['saka', 7],
    ['eze', 7],
    ['trossard', 6],
  ],
);
const titleKey = (value: string): string => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function verifiedTitleSeasonChecks(club: ClubFeed, squad: SquadFeed): SeasonIssue[] {
  const issues: SeasonIssue[] = [];
  const ls = club.lastSeason;
  if (!ls || !/2025\/26/.test(ls.label)) return issues;

  for (const [k, expected] of Object.entries(VERIFIED_TITLE_ROW) as Array<[keyof typeof VERIFIED_TITLE_ROW, number]>) {
    if (ls.row[k] !== expected) {
      issues.push({ check: 'verified-title-season', message: `2025/26 table ${k} ${ls.row[k]} ≠ verified ${expected}` });
    }
  }
  const headlines = new Map(ls.headlineStats.map((s) => [titleKey(s.l), s.v]));
  for (const [label, expected] of VERIFIED_TITLE_HEADLINES) {
    if (headlines.get(label) !== expected) {
      issues.push({ check: 'verified-title-season', message: `2025/26 headline ${label} ${headlines.get(label) ?? 'missing'} ≠ verified ${expected}` });
    }
  }

  const clubScorers = new Map(ls.scorers.goals.map((s) => [titleKey(s.n), s.v]));
  const squadByName = new Map(squad.players.map((p) => [titleKey(p.name), p]));
  for (const [name, expected] of VERIFIED_TITLE_SCORERS) {
    if (clubScorers.get(name) !== expected) {
      issues.push({ check: 'verified-title-season', message: `2025/26 scorer ${name} ${clubScorers.get(name) ?? 'missing'} ≠ verified ${expected}` });
    }
    const player = squadByName.get(name);
    if (player?.stats && player.stats.goals !== expected) {
      issues.push({ check: 'verified-title-season', message: `2025/26 squad ${player.name} goals ${player.stats.goals} ≠ verified league goals ${expected}` });
    }
  }

  return issues;
}

function verifiedFixtureChecks(fixtures: FixturesFeed): SeasonIssue[] {
  const issues: SeasonIssue[] = [];
  if (!/2026\/27/.test(fixtures.season)) return issues;

  const staleOpponents = new Set(['Fulham', 'Wolves', 'Leicester']);
  const staleIds = new Set([
    'pl-ful-2026-08-22',
    'pl-wol-2026-08-26',
    'pl-lei-2026-09-27',
    'ucl-psg-2026-09-24',
    'ucl-atm-2026-10-07',
  ]);
  for (const f of fixtures.fixtures) {
    if (staleIds.has(f.id) || staleOpponents.has(f.opponent)) {
      issues.push({ check: 'verified-fixtures', message: `stale 2026/27 fixture still present: ${f.id} ${f.opponent}` });
    }
    if (fixtures.provisional && (f.tv || f.opponentForm?.length)) {
      issues.push({ check: 'verified-fixtures', message: `provisional fixture ${f.id} carries guessed TV/opponent form` });
    }
  }

  const shield = fixtures.fixtures.find((f) => f.id === 'cs-mci-2026-08-16');
  if (!shield) {
    issues.push({ check: 'verified-fixtures', message: 'Community Shield fixture missing' });
  } else {
    const ground = shield.ground ?? '';
    if (/wembley/i.test(ground) || !/cardiff|principality|millennium/i.test(ground)) {
      issues.push({ check: 'verified-fixtures', message: `Community Shield ground "${ground}" is not the verified Cardiff venue` });
    }
  }

  const firstLeague = fixtures.fixtures
    .filter((f) => f.comp === 'Premier League')
    .sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc))[0];
  if (
    !firstLeague ||
    firstLeague.id !== 'pl-cov-2026-08-21' ||
    firstLeague.opponent !== 'Coventry City' ||
    firstLeague.venue !== 'H'
  ) {
    issues.push({ check: 'verified-fixtures', message: 'first league fixture must be Coventry City at home on 21 August 2026' });
  }

  return issues;
}

/** Per-player season log (the season-by-season history): every figure ≥ 0 and
 *  plausible, season strings well-formed, and — the consistency teeth — the
 *  verified title row must equal the headline `stats`. */
function playerSeasonChecks(name: string, seasons: SeasonStat[], stats: { apps: number; goals: number; assists: number }): SeasonIssue[] {
  const out: SeasonIssue[] = [];
  for (const s of seasons) {
    if (!SEASON_RE.test(s.season)) {
      out.push({ check: 'player-seasons', message: `${name}: season "${s.season}" not in YYYY/YY form` });
    }
    const figs: Array<readonly [string, number | undefined]> = [
      ['apps', s.apps],
      ['goals', s.goals],
      ['assists', s.assists], // optional — only checked when present
      ['cleanSheets', s.cleanSheets], // optional (keepers) — only checked when present
    ];
    for (const [k, v] of figs) {
      if (v !== undefined && (!Number.isFinite(v) || v < 0)) {
        out.push({ check: 'player-seasons', message: `${name} ${s.season}: ${k} ${v} < 0 or non-finite` });
      }
    }
    // A keeper can't keep more clean sheets than appearances he made.
    if (s.cleanSheets !== undefined && s.cleanSheets > s.apps) {
      out.push({
        check: 'player-seasons',
        message: `${name} ${s.season}: clean sheets ${s.cleanSheets} exceed apps ${s.apps}`,
      });
    }
    if (s.apps > PLAUSIBLE_MAX_SEASON_APPS) {
      out.push({ check: 'player-seasons', message: `${name} ${s.season}: apps ${s.apps} exceeds plausible max (${PLAUSIBLE_MAX_SEASON_APPS})` });
    }
    // A season can't return more goal-involvements than there were appearances
    // to make them in (a generous but real ceiling — catches a transposed digit).
    if (s.goals + (s.assists ?? 0) > s.apps * 3) {
      out.push({
        check: 'player-seasons',
        message: `${name} ${s.season}: goal-involvements implausible vs ${s.apps} apps`,
      });
    }
    // The verified title season must reconcile with the headline figures
    // (apps + goals — the verified, displayed columns). Keyed on the SEASON,
    // not the optional `fiction` flag, so a title row authored without the flag
    // can't silently skip the check. An `away` (loan/other-move) row is NOT
    // Arsenal apps and the UI shows a loan label, not the headline figures, so
    // the headline-mismatch reconciliation legitimately does not apply to it.
    if (s.season === TITLE_SEASON && !s.away) {
      if (s.apps !== stats.apps || s.goals !== stats.goals) {
        out.push({
          check: 'player-seasons',
          message: `${name}: ${TITLE_SEASON} row ${s.apps}/${s.goals} ≠ headline ${stats.apps}/${stats.goals}`,
        });
      }
    }
  }
  return out;
}

/** Single-season top-flight scoring record guard (Haaland's 36 was all-comps;
 *  the 38-game league record is 34). Anything above this is almost certainly
 *  an inflated/duplicated number, so we flag it for a human. */
const PLAUSIBLE_MAX_LEAGUE_GOALS = 34;

export function runSeasonChecks(input: {
  fixtures: FixturesFeed;
  club: ClubFeed;
  squad: SquadFeed;
  match?: MatchFeed;
  lore?: LoreFeed;
  codex?: CodexFeed;
}): SeasonIssue[] {
  const issues: SeasonIssue[] = [];
  const { club, squad, fixtures, match, lore, codex } = input;
  const ls = club.lastSeason;

  if (/2026\/27/.test(squad.season)) {
    for (const pl of squad.players) {
      if (pl.stats || pl.seasons?.length || pl.ratings || pl.form?.length) {
        issues.push({ check: 'squad-stat-source', message: `${pl.name} carries player stats outside the verified club table` });
      }
    }
  }

  // "Last time out" must be DERIVED, never an arbitrary hardcode: it has to
  // equal the most recent actually-played match. If 2026/27 fixtures have been
  // played, lastResult must be the latest of those; otherwise it must match the
  // most recent prior-season result. This catches the Newcastle-vs-reality drift.
  if (match?.lastResult && ls?.results?.length) {
    const lr = match.lastResult;
    const playedFixtures = fixtures.fixtures
      .filter((f) => f.status === 'ft' && f.score)
      .sort((a, b) => Date.parse(b.kickoffUtc) - Date.parse(a.kickoffUtc));
    if (playedFixtures.length > 0) {
      if (lr.matchId !== playedFixtures[0]!.id) {
        issues.push({
          check: 'last-result',
          message: `lastResult ${lr.matchId} ≠ latest played fixture ${playedFixtures[0]!.id}`,
        });
      }
    } else {
      const top = ls.results[0]!;
      const lrHome = lr.venue === 'H';
      if (top.opp !== lr.opponent || top.home !== lrHome) {
        issues.push({
          check: 'last-result',
          message: `lastResult (${lr.opponent} ${lr.venue}) ≠ most-recent result (${top.opp} ${top.home ? 'H' : 'A'})`,
        });
      }
      if (lr.score && top.score !== `${lr.score.home}–${lr.score.away}`) {
        issues.push({
          check: 'last-result',
          message: `lastResult score ${lr.score.home}–${lr.score.away} ≠ most-recent result ${top.score}`,
        });
      }
    }
  }

  if (ls) {
    issues.push(...verifiedTitleSeasonChecks(club, squad));

    const { p, w, d, l, pts } = ls.row;
    if (w + d + l !== p) {
      issues.push({ check: 'table-arithmetic', message: `W+D+L (${w + d + l}) ≠ P (${p})` });
    }
    if (3 * w + d !== pts) {
      issues.push({ check: 'table-arithmetic', message: `points ${pts} ≠ 3·W+D (${3 * w + d})` });
    }

    const teamGoals = Number(ls.headlineStats.find((s) => /goal/i.test(s.l))?.v ?? NaN);
    if (Number.isFinite(teamGoals)) {
      const sumGoals = ls.scorers.goals.reduce((a, s) => a + s.v, 0);
      if (sumGoals > teamGoals) {
        issues.push({
          check: 'scorers-exceed-team',
          message: `listed scorers total ${sumGoals} > team goals ${teamGoals}`,
        });
      }
      for (const s of ls.scorers.goals) {
        if (s.v > teamGoals) {
          issues.push({ check: 'player-exceeds-team', message: `${s.n} ${s.v} > team ${teamGoals}` });
        }
      }
    }
    for (const s of ls.scorers.goals) {
      if (s.v > PLAUSIBLE_MAX_LEAGUE_GOALS) {
        issues.push({
          check: 'implausible-tally',
          message: `${s.n} ${s.v} league goals exceeds the plausible single-season max (${PLAUSIBLE_MAX_LEAGUE_GOALS})`,
        });
      }
    }

    // Cross-feed: a club scorer's tally must equal that player's squad stat.
    // Arrival players carry no verified stat line, so they're absent from the map
    // (and never appear as scorers) — the cross-feed check skips them cleanly.
    const squadByName = new Map(
      squad.players.filter((p2) => p2.stats).map((p2) => [p2.name, p2.stats!]),
    );
    for (const s of ls.scorers.goals) {
      const st = squadByName.get(s.n);
      if (st && st.goals !== s.v) {
        issues.push({
          check: 'cross-feed-mismatch',
          message: `${s.n} goals: club ${s.v} ≠ squad ${st.goals}`,
        });
      }
    }
    for (const s of ls.scorers.assists) {
      const st = squadByName.get(s.n);
      if (st && st.assists !== s.v) {
        issues.push({
          check: 'cross-feed-mismatch',
          message: `${s.n} assists: club ${s.v} ≠ squad ${st.assists}`,
        });
      }
    }

    // A player can't have made more appearances than games played. A recent
    // arrival carries no verified stat line — there's nothing to reconcile, so
    // the appearance/goal guards skip him rather than read a fabricated zero.
    for (const pl of squad.players) {
      if (!pl.stats) continue;
      if (pl.stats.apps > p) {
        issues.push({ check: 'apps-exceed-games', message: `${pl.name} apps ${pl.stats.apps} > games ${p}` });
      }
      if (pl.stats.goals > teamGoals && Number.isFinite(teamGoals)) {
        issues.push({ check: 'player-exceeds-team', message: `${pl.name} goals ${pl.stats.goals} > team ${teamGoals}` });
      }
      // Prose can't contradict the stat (the timeline-drift guard).
      if (pl.story) {
        const prose = [
          pl.note ?? '',
          pl.story.lede,
          ...pl.story.chapters.map((c) => c.text),
          ...pl.story.timeline.map((t) => t.event),
        ].join(' • ');
        issues.push(...proseStatDrift(pl.name, prose, pl.stats));
      }
    }
  }

  // Tribute ratings (independent of lastSeason): each attribute + overall in
  // [1,99], and overall within a sane band of the attribute mean.
  for (const pl of squad.players) {
    const r = pl.ratings;
    if (!r) continue;
    const vals = [r.overall, r.pace, r.shooting, r.passing, r.dribbling, r.defending, r.physical];
    for (const v of vals) {
      if (!Number.isFinite(v) || v < 1 || v > 99) {
        issues.push({ check: 'player-ratings', message: `${pl.name}: rating ${v} out of range (1–99)` });
      }
    }
    const mean = RATING_ATTRS.reduce((a, k) => a + r[k], 0) / RATING_ATTRS.length;
    if (Math.abs(r.overall - mean) > OVERALL_BAND) {
      issues.push({
        check: 'player-ratings',
        message: `${pl.name}: overall ${r.overall} is far from attribute mean ${mean.toFixed(0)}`,
      });
    }
  }

  // Season-by-season history (independent of lastSeason): each row plausible and
  // well-formed, and the verified title row reconciled with the headline stat.
  for (const pl of squad.players) {
    const seasons = pl.seasons as SeasonStat[] | undefined;
    // An arrival with no verified stat line carries no season log either, so
    // there is nothing to reconcile — skip cleanly (no false flag).
    if (!seasons?.length || !pl.stats) continue;
    issues.push(...playerSeasonChecks(pl.name, seasons, pl.stats));
  }

  // Fixtures: unique ids, parseable kickoffs, short codes present.
  issues.push(...verifiedFixtureChecks(fixtures));
  const seen = new Set<string>();
  for (const f of fixtures.fixtures) {
    if (seen.has(f.id)) issues.push({ check: 'fixture-shape', message: `duplicate fixture id ${f.id}` });
    seen.add(f.id);
    if (Number.isNaN(Date.parse(f.kickoffUtc))) {
      issues.push({ check: 'fixture-shape', message: `fixture ${f.id} bad kickoff ${f.kickoffUtc}` });
    }
    // A played fixture must carry a score; a scheduled one must not.
    if (f.status === 'ft' && !f.score) {
      issues.push({ check: 'result-consistency', message: `fixture ${f.id} is ft but has no score` });
    }
    if (f.status === 'scheduled' && f.score) {
      issues.push({ check: 'result-consistency', message: `fixture ${f.id} is scheduled but carries a score` });
    }
  }

  // h2h-entry — a connected-history link must point at a codex entry that
  // actually exists (no dangling deep links). Honesty guard for the
  // match-detail "From the archive" chip: an entryId that resolves to nothing
  // would be an invented connection, which this fails. Only runs when the
  // codex feed is supplied (the corpus gate passes it).
  if (codex && fixtures.h2h) {
    const ids = new Set<string>();
    for (const e of codex.entries) {
      ids.add(e.id);
      for (const a of e.aliases ?? []) ids.add(a);
    }
    for (const [opp, rec] of Object.entries(fixtures.h2h)) {
      const id = rec.entryId;
      if (!id) continue;
      const resolved = codex.redirects?.[id] ?? id;
      if (!ids.has(resolved)) {
        issues.push({
          check: 'h2h-entry',
          message: `h2h "${opp}": entryId "${id}" does not resolve to a codex entry`,
        });
      }
    }
  }

  if (lore) issues.push(...runLoreChecks(lore, fixtures));

  return issues;
}
