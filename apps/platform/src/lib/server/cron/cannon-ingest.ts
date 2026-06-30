/**
 * The Cannon — scheduled season ingest (fires with the 5-minute cron).
 *
 * Three jobs, all idempotent (publishFeed no-ops on identical payloads):
 *   1. Fixtures refresh — provider-sourced, at most hourly, merged so manual
 *      edits (difficulty, ground, tv, h2h, manual-only fixtures) survive.
 *   2. Match-live phase machine — schedule-derived idle→pre→live→ft
 *      transitions that work with NO provider at all; a configured provider
 *      upgrades the live window with real score/minute/events.
 *   3. Provenance — provider publishes are stamped `external-api`; the
 *      schedule machine stamps `manual`/`scheduler` so a reader can always
 *      tell where a datum came from.
 *
 * A payload with `"lock": true` (set via the publish script for manual
 * matchday control) is never overwritten by this handler.
 */
import type { CronEnv } from './index';
import { getLatestFeed, publishFeed } from '../feeds/store';
import { createFootballDataProvider } from '../cannon/providers/football-data';
import { gateNews } from '../cannon/news/gate';
import { fetchCandidates, resolveNewsGateway, type NewsGatewayEnv } from '../cannon/news/gateway';
import type { NewsGateway, RawCandidate, VerifiedCard } from '../cannon/news/types';
import { AiCallBudget, DEFAULT_DAILY_AI_CALL_CAP, meterGateway } from '../cannon/news/budget';
import { ledgerGateway, type CannonNewsUsageRecorder } from '../cannon/news/ledger';
import { recordAiUsageEvent } from '../ai/router';
import { isExpired, reconcileVerified, withTtl } from '../cannon/news/staleness';
import { autoVerifyContributions } from '../../../routes/api/cannon/contribute/auto-verify';
import { buildLoreEntry, STANDOUT_CAP, type ArcPhase, type LoreEntry, type StandoutTake, type Venue } from '../cannon/lore';
import type {
  CannonFixture,
  CannonMatchEvent,
  CannonScore,
  FootballDataProvider,
  ProviderMatchState,
} from '../cannon/providers/types';

const HOUR = 3_600_000;
const MIN = 60_000;

/** Live coverage window: 90min before kickoff → 150min after (ET + pens safe). */
export const PRE_WINDOW_MS = 6 * HOUR;
export const LIVE_GRACE_MS = 150 * MIN;
/** How long a finished match owns the Now screen before reverting to idle. */
export const FT_HOLD_MS = 36 * HOUR;
const FIXTURES_REFRESH_MS = 55 * MIN;

/**
 * News cadence — decoupled from the 5-minute match cron. The news step only
 * runs when at least this long has passed since the last news run (tracked via
 * a KV timestamp), so summarise/verify fire a few times an hour, not every tick.
 */
export const NEWS_CADENCE_MS = 25 * MIN;
export const NEWS_LAST_RAN_KEY = 'cannon-news-last-ran';
/** Hard ceiling on candidates vetted per run (bounds AI spend per tick). */
export const DEFAULT_PER_RUN_CEILING = 12;
/** When the AI verifier holds every card, keep a tiny current wire alive. */
const REPORTED_FALLBACK_LIMIT = 4;

export interface FixturesPayload {
  season: string;
  club?: string;
  clubShort?: string;
  tablePosition?: number | null;
  fixtures: CannonFixture[];
  h2h?: Record<string, unknown>;
}

export interface MatchLivePayload {
  phase: 'idle' | 'pre' | 'live' | 'ht' | 'ft';
  matchId: string;
  kickoffUtc: string;
  comp?: string;
  opponent: string;
  opponentShort?: string;
  venue?: string;
  ground?: string | null;
  score: CannonScore | null;
  minute: number | null;
  events: CannonMatchEvent[];
  lineups?: unknown;
  preview?: unknown;
  lastResult?: Record<string, unknown> | null;
  lock?: boolean;
}

/** Merge a provider fixture list over the manual one. Manual editorial fields win. */
export function mergeFixtures(
  manual: FixturesPayload,
  provided: CannonFixture[],
): FixturesPayload {
  const byId = new Map(manual.fixtures.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const merged: CannonFixture[] = provided.map((p) => {
    seen.add(p.id);
    const m = byId.get(p.id);
    if (!m) return { ...p, difficulty: p.difficulty ?? 'mid' };
    return {
      ...m,
      // Provider owns the facts that change without anyone editing JSON.
      kickoffUtc: p.kickoffUtc,
      status: p.status,
      score: p.score ?? m.score ?? null,
      // Manual owns the editorial layer when present.
      ground: m.ground ?? p.ground ?? null,
      tv: m.tv ?? p.tv ?? null,
      difficulty: m.difficulty ?? p.difficulty ?? 'mid',
    };
  });
  // Manual-only fixtures (e.g. competitions the provider doesn't carry) survive.
  for (const m of manual.fixtures) {
    if (!seen.has(m.id)) merged.push(m);
  }
  merged.sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc));
  return { ...manual, fixtures: merged };
}

function nextFixture(fixtures: CannonFixture[], nowMs: number): CannonFixture | null {
  const upcoming = fixtures
    .filter((f) => f.status !== 'postponed' && Date.parse(f.kickoffUtc) + LIVE_GRACE_MS > nowMs && f.status !== 'ft')
    .sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc));
  return upcoming[0] ?? null;
}

function lastFinished(fixtures: CannonFixture[], nowMs: number): CannonFixture | null {
  const done = fixtures
    .filter((f) => f.status === 'ft' && Date.parse(f.kickoffUtc) < nowMs)
    .sort((a, b) => Date.parse(b.kickoffUtc) - Date.parse(a.kickoffUtc));
  return done[0] ?? null;
}

function resultFromFixture(f: CannonFixture): Record<string, unknown> {
  const s = f.score ?? null;
  const label = s ? `Arsenal ${s.home}–${s.away} ${f.opponent}` : `Arsenal v ${f.opponent}`;
  return {
    matchId: f.id,
    label,
    opponent: f.opponent,
    opponentShort: f.opponentShort,
    venue: f.venue,
    comp: f.comp,
    score: s,
    playedAt: f.kickoffUtc,
  };
}

/**
 * The pure phase machine. Returns the next match-live payload, or null when
 * nothing should change. Works with `live = null` (manual mode): phases still
 * advance off the clock, score stays honest (null, not fabricated).
 */
export function planMatchLive(input: {
  nowMs: number;
  fixtures: FixturesPayload;
  current: MatchLivePayload | null;
  live: ProviderMatchState | null;
}): MatchLivePayload | null {
  const { nowMs, fixtures, current, live } = input;
  if (current?.lock) return null;

  const next = nextFixture(fixtures.fixtures, nowMs);
  const finished = lastFinished(fixtures.fixtures, nowMs);

  // A freshly-finished match holds the screen in `ft` before going idle.
  const ftHold =
    finished && nowMs - Date.parse(finished.kickoffUtc) < FT_HOLD_MS ? finished : null;

  const carry = {
    preview: current?.preview,
    lineups: current?.lineups ?? null,
    lastResult: current?.lastResult ?? null,
  };

  if (!next && !ftHold) {
    // No upcoming fixture and no fresh result. If a window passed with no
    // result published (manual mode, nobody ran the script), revert to idle
    // keyed to the most recent past fixture so the app never shows a stale
    // "live" state forever.
    const lastPast =
      fixtures.fixtures
        .filter((f) => Date.parse(f.kickoffUtc) < nowMs)
        .sort((a, b) => Date.parse(b.kickoffUtc) - Date.parse(a.kickoffUtc))[0] ?? null;
    const base = finished ?? lastPast;
    if (!base && !current) return null;
    return {
      phase: 'idle',
      matchId: base?.id ?? current?.matchId ?? 'season',
      kickoffUtc: base?.kickoffUtc ?? current?.kickoffUtc ?? new Date(nowMs).toISOString(),
      comp: base?.comp ?? current?.comp,
      opponent: base?.opponent ?? current?.opponent ?? '',
      opponentShort: base?.opponentShort ?? current?.opponentShort,
      venue: base?.venue ?? current?.venue,
      score: null,
      minute: null,
      events: [],
      ...carry,
      lastResult: finished ? resultFromFixture(finished) : carry.lastResult,
    };
  }

  // Inside the live window of the next fixture?
  if (next) {
    const ko = Date.parse(next.kickoffUtc);
    const inPre = nowMs >= ko - PRE_WINDOW_MS && nowMs < ko;
    const inLive = nowMs >= ko && nowMs < ko + LIVE_GRACE_MS;

    if (inLive || (live && live.fixtureId === next.id && live.phase !== 'pre')) {
      const phase = live?.phase === 'ft' ? 'ft' : live?.phase === 'ht' ? 'ht' : 'live';
      const payload: MatchLivePayload = {
        phase,
        matchId: next.id,
        kickoffUtc: next.kickoffUtc,
        comp: next.comp,
        opponent: next.opponent,
        opponentShort: next.opponentShort,
        venue: next.venue,
        ground: next.ground ?? null,
        score: live?.score ?? null,
        minute: live?.minute ?? null,
        events: live?.events ?? [],
        ...carry,
      };
      if (phase === 'ft' && live?.score) {
        payload.lastResult = resultFromFixture({ ...next, status: 'ft', score: live.score });
      }
      return payload;
    }

    if (inPre) {
      return {
        phase: 'pre',
        matchId: next.id,
        kickoffUtc: next.kickoffUtc,
        comp: next.comp,
        opponent: next.opponent,
        opponentShort: next.opponentShort,
        venue: next.venue,
        ground: next.ground ?? null,
        score: null,
        minute: null,
        events: [],
        ...carry,
      };
    }
  }

  // Post-match hold, or plain idle pointing at the next fixture.
  if (ftHold && (!next || nowMs < Date.parse(ftHold.kickoffUtc) + FT_HOLD_MS)) {
    const heldResult = resultFromFixture(ftHold);
    // If the current payload already shows this ft state, don't re-publish.
    if (current?.phase === 'ft' && current.matchId === ftHold.id) return null;
    return {
      phase: 'ft',
      matchId: ftHold.id,
      kickoffUtc: ftHold.kickoffUtc,
      comp: ftHold.comp,
      opponent: ftHold.opponent,
      opponentShort: ftHold.opponentShort,
      venue: ftHold.venue,
      score: ftHold.score ?? null,
      minute: null,
      events: current?.matchId === ftHold.id ? (current?.events ?? []) : [],
      ...carry,
      lastResult: heldResult,
    };
  }

  if (!next) return null;
  return {
    phase: 'idle',
    matchId: next.id,
    kickoffUtc: next.kickoffUtc,
    comp: next.comp,
    opponent: next.opponent,
    opponentShort: next.opponentShort,
    venue: next.venue,
    ground: next.ground ?? null,
    score: null,
    minute: null,
    events: [],
    ...carry,
    lastResult: finished ? resultFromFixture(finished) : carry.lastResult,
  };
}

export interface CannonIngestEnv extends CronEnv, NewsGatewayEnv {
  CANNON_FOOTBALL_API_TOKEN?: string;
}

type TodayCategory = 'lead' | 'players' | 'transfers' | 'club' | 'match' | 'international';
type TodayCertainty = 'official' | 'verified' | 'reported' | 'developing' | 'unconfirmed';
type TodayDiscussionRoom = 'match' | 'TRANSFERS' | 'SEASON' | 'ANALYSIS' | 'all';

interface TodayBriefItem {
  id: string;
  category: TodayCategory;
  title: string;
  summary: string;
  body?: string;
  certainty: TodayCertainty;
  source: string;
  sources?: number;
  storyCount?: number;
  publishedAt: string;
  updatedAt?: string;
  discussionRoom: TodayDiscussionRoom;
}

interface TodayDispatch {
  id: string;
  date: string;
  updatedAt: string;
  lead: TodayBriefItem;
  lanes: TodayBriefItem[];
  changes?: TodayBriefItem[];
  more?: TodayBriefItem[];
}

export interface NewsPayload {
  items: Array<VerifiedCard | (Record<string, unknown> & {
    id: string;
    title: string;
    summary: string;
    source: string;
    publishedAt: string;
    url?: string;
  })>;
  today?: TodayDispatch | null;
}

function londonDate(nowMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function categoryForText(textInput: string): Exclude<TodayCategory, 'lead'> {
  const text = textInput.toLowerCase();
  if (/\b(world cup|international|england|brazil|france|spain|germany|italy|netherlands|ghana|sweden|national team)\b/.test(text)) return 'international';
  if (/\b(transfer|sign|signed|deal|fee|bid|loan|contract|medical|target)\b/.test(text)) return 'transfers';
  if (/\b(injury|fitness|saka|rice|odegaard|saliba|gabriel|raya|jesus|havertz|player|squad)\b/.test(text)) return 'players';
  if (/\b(fixture|kick.?off|match|premier league|champions league|cup|opponent|emirates)\b/.test(text)) return 'match';
  return 'club';
}

function todayCategory(card: VerifiedCard): Exclude<TodayCategory, 'lead'> {
  return categoryForText(`${card.title} ${card.summary}`);
}

function trimReportText(text: string, max = 340): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const clipped = clean.slice(0, max - 1);
  const sentence = clipped.match(/^(.+[.!?])\s+\S*$/)?.[1];
  return `${sentence ?? clipped.trimEnd()}…`;
}

function reportedSummary(candidate: RawCandidate): string {
  const body = trimReportText(candidate.text);
  if (body && body.toLowerCase() !== candidate.title.trim().toLowerCase()) return body;
  return candidate.title.trim();
}

function briefBody(card: VerifiedCard): string {
  const summary = trimReportText(card.summary, 420);
  if (!summary) return card.title;
  const context = card.sources > 1
    ? `${card.sources} sources are aligned on this item.`
    : `Carried as a source-reported item from ${card.source}.`;
  return `${summary}\n\n${context}`;
}

function reportedFallbackCards(candidates: RawCandidate[]): VerifiedCard[] {
  const seen = new Set<string>();
  const cards: VerifiedCard[] = [];
  for (const candidate of candidates) {
    const key = `${candidate.sourceName}:${candidate.title}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cards.push({
      id: `reported-${candidate.id}`,
      title: candidate.title,
      summary: reportedSummary(candidate),
      source: candidate.sourceName,
      sources: 1,
      verified: false,
      publishedAt: candidate.publishedAt,
    });
    if (cards.length >= REPORTED_FALLBACK_LIMIT) break;
  }
  return cards;
}

function discussionRoomFor(category: TodayCategory): TodayDiscussionRoom {
  switch (category) {
    case 'match':
    case 'lead':
      return 'match';
    case 'transfers':
      return 'TRANSFERS';
    case 'international':
    case 'players':
    case 'club':
      return 'ANALYSIS';
    default:
      return 'all';
  }
}

function briefFromCard(card: VerifiedCard, category: TodayCategory, nowIso: string): TodayBriefItem {
  const isOfficialSource = /\b(arsenal\.com|premier league|the fa|uefa|fifa)\b/i.test(card.source);
  const sourceCategory = category === 'lead' ? todayCategory(card) : category;
  const isTransfer = sourceCategory === 'transfers';
  const certainty: TodayCertainty = card.verified
    ? 'verified'
    : isOfficialSource
      ? 'official'
      : isTransfer
        ? 'unconfirmed'
        : 'reported';

  return {
    id: `live-${card.id}`,
    category,
    title: card.title,
    summary: card.summary,
    body: briefBody(card),
    certainty,
    source: card.source,
    sources: card.sources,
    storyCount: card.sources,
    publishedAt: card.publishedAt,
    updatedAt: nowIso,
    discussionRoom: discussionRoomFor(category),
  };
}

function buildTodayDispatch(cards: VerifiedCard[], nowMs: number, fallback?: TodayDispatch | null): TodayDispatch | null {
  const sorted = [...cards].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  if (sorted.length === 0) return fallback ?? null;
  const nowIso = new Date(nowMs).toISOString();
  const leadCard = sorted[0]!;
  const lead = briefFromCard(leadCard, 'lead', nowIso);
  const rest = sorted.slice(1).map((card) => briefFromCard(card, todayCategory(card), nowIso));
  const lanes = rest.slice(0, 3);
  const more = rest.slice(3);
  const visibleIds = new Set([lead.id, ...lanes.map((item) => item.id)]);
  const changes = sorted
    .map((card) => briefFromCard(card, todayCategory(card), nowIso))
    .filter((item) => !visibleIds.has(item.id))
    .slice(0, 4);
  return {
    id: `today-live-${londonDate(nowMs)}`,
    date: londonDate(nowMs),
    updatedAt: nowIso,
    lead,
    lanes,
    changes,
    more,
  };
}

function todayNeedsRefresh(cards: VerifiedCard[], today: TodayDispatch | null | undefined, nowMs: number): boolean {
  if (cards.length === 0) return false;
  const sorted = [...cards].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const lead = sorted[0];
  if (!lead) return false;
  return today?.id !== `today-live-${londonDate(nowMs)}` || today.lead?.id !== `live-${lead.id}`;
}

function isVerifiedCard(item: NewsPayload['items'][number]): item is VerifiedCard {
  return (item as VerifiedCard).verified === true && typeof (item as VerifiedCard).sources === 'number';
}

/**
 * News step (Phase 4). Config-gated to NO-OP in manual mode: with no gateway
 * configured (no `CANNON_NEWS_AI_*` secret), this returns `{ published:false }`
 * and the existing seeded/editorial news feed is left completely untouched.
 *
 * When a gateway + candidates ARE present: cluster → summarise → multi-source
 * verify → publish ONLY the vetted cards. Vetted cards REPLACE the prior set of
 * gate-published cards (verified items), while any legacy/editorial items that
 * carry an outbound url are preserved (manual editorial isn't clobbered).
 *
 * Idempotent via publishFeed's hash no-op: identical vetted output → no bump.
 */
export async function planCannonNews(
  db: D1Database,
  nowMs: number,
  deps: { gateway: NewsGateway | null; candidates: RawCandidate[]; perRunCeiling?: number },
): Promise<{ published: boolean; cards: number }> {
  const { gateway } = deps;
  // Per-run article ceiling — bound how many candidates we ever vet in one run
  // (a runaway feed can't blow the AI budget; the rest wait for the next tick).
  const ceiling = deps.perRunCeiling ?? DEFAULT_PER_RUN_CEILING;
  const candidates = deps.candidates.slice(0, ceiling);

  const newsEnv = await getLatestFeed(db, 'cannon', 'news');
  const existingPayload = newsEnv?.payload as NewsPayload | undefined;
  const existing = existingPayload?.items ?? [];
  const existingToday = existingPayload?.today ?? null;
  // Split editorial (url-carrying, manual) from gate-produced verified cards.
  const editorial = existing.filter((it) => typeof (it as { url?: unknown }).url === 'string');
  const priorVerified = existing.filter((it): it is VerifiedCard => typeof (it as { url?: unknown }).url !== 'string' && isVerifiedCard(it));

  // Manual mode (no gateway) or nothing to ingest: still EXPIRE stale verified
  // cards so a denied rumour can't linger forever, even with the AI off.
  if (!gateway || candidates.length === 0) {
    const live = priorVerified.filter((c) => !isExpired(c, nowMs));
    if (live.length === priorVerified.length && !todayNeedsRefresh(live, existingToday, nowMs)) return { published: false, cards: 0 };
    const res = await publishFeed(db, {
      appSlug: 'cannon',
      feedId: 'news',
      dataSchema: 'cannon.news.v1',
      payload: { items: [...live, ...editorial], today: buildTodayDispatch(live, nowMs, existingToday) } satisfies NewsPayload,
      source: { kind: 'external-api', name: 'cannon-news-gate' },
      updatedAt: new Date(nowMs).toISOString(),
      nowMs,
    });
    return { published: res.changed, cards: 0 };
  }

  const gatedRaw = await gateNews(candidates, gateway, { minSources: 1 });
  const vettedRaw = gatedRaw.length > 0 ? gatedRaw : reportedFallbackCards(candidates);
  // Stamp a TTL on each freshly-vetted card (staleness/retraction).
  const vetted = vettedRaw.map((c) => withTtl(c, nowMs));

  // Nothing cleared the gate this run: don't churn the feed. Still expire any
  // stale prior verified cards (so a denied rumour doesn't linger), but if
  // nothing is stale either, no-op exactly as before.
  if (vetted.length === 0) {
    const live = priorVerified.filter((c) => !isExpired(c, nowMs));
    if (live.length === priorVerified.length && !todayNeedsRefresh(live, existingToday, nowMs)) return { published: false, cards: 0 };
    const res = await publishFeed(db, {
      appSlug: 'cannon',
      feedId: 'news',
      dataSchema: 'cannon.news.v1',
      payload: { items: [...live, ...editorial], today: buildTodayDispatch(live, nowMs, existingToday) } satisfies NewsPayload,
      source: { kind: 'external-api', name: 'cannon-news-gate' },
      updatedAt: new Date(nowMs).toISOString(),
      nowMs,
    });
    return { published: res.changed, cards: 0 };
  }

  // Reconcile: fresh cards supersede same-subject/expired prior verified cards;
  // surviving non-stale verified cards are kept. Then re-attach editorial.
  const verified = reconcileVerified(vetted, priorVerified, nowMs);
  const vettedIds = new Set(verified.map((v) => v.id));
  const keptEditorial = editorial.filter((it) => !vettedIds.has(it.id));

  const items = [...verified, ...keptEditorial];

  const res = await publishFeed(db, {
    appSlug: 'cannon',
    feedId: 'news',
    dataSchema: 'cannon.news.v1',
    payload: { items, today: buildTodayDispatch(verified, nowMs, existingToday) } satisfies NewsPayload,
    source: { kind: 'external-api', name: 'cannon-news-gate' },
    updatedAt: new Date(nowMs).toISOString(),
    nowMs,
  });

  return { published: res.changed, cards: vetted.length };
}

interface LorePayload {
  entries: LoreEntry[];
}

const ARC_PHASES: ArcPhase[] = ['pre', 'ht', 'ft'];

/** Read the live aggregate Gauge for a match — same SQL shapes as gauge/+server.ts. */
async function readGaugeSnapshot(
  db: D1Database,
  matchId: string,
): Promise<{ avg: number | null; n: number; moods: Record<string, number> }> {
  const agg = await db
    .prepare(
      'SELECT ROUND(AVG(rating), 1) AS avg, COUNT(rating) AS count FROM cannon_gauge WHERE match_id = ?1 AND rating IS NOT NULL',
    )
    .bind(matchId)
    .first<{ avg: number | null; count: number }>();

  const moodRows = (
    await db
      .prepare(
        'SELECT mood, COUNT(*) AS n FROM cannon_gauge WHERE match_id = ?1 AND mood IS NOT NULL GROUP BY mood',
      )
      .bind(matchId)
      .all()
  ).results as unknown as Array<{ mood: string; n: number }>;

  const total = (moodRows ?? []).reduce((sum, r) => sum + r.n, 0);
  const moods: Record<string, number> = { buzzing: 0, relieved: 0, anxious: 0, frustrated: 0 };
  if (total > 0) for (const r of moodRows) moods[r.mood] = Math.round((r.n / total) * 100);

  return { avg: agg?.avg ?? null, n: agg?.count ?? 0, moods };
}

/**
 * Capture a gauge-arc snapshot for the current phase. Idempotent: the
 * (match_id, phase) PRIMARY KEY + INSERT … ON CONFLICT DO NOTHING means each
 * phase is written exactly once, by the first cron run that observes it.
 */
async function captureGaugeArc(db: D1Database, matchId: string, phase: ArcPhase, nowMs: number): Promise<void> {
  const snap = await readGaugeSnapshot(db, matchId);
  await db
    .prepare(
      'INSERT INTO cannon_gauge_arc (match_id, phase, avg, moods_json, n, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(match_id, phase) DO NOTHING',
    )
    .bind(matchId, phase, snap.avg, JSON.stringify(snap.moods), snap.n, nowMs)
    .run();
}

/** Gather + assemble the lore entry for a finished match from captured D1 data. */
async function buildLoreFromCapture(
  db: D1Database,
  match: MatchLivePayload,
  score: CannonScore,
  rolledAt: string,
): Promise<LoreEntry> {
  const matchId = match.matchId;

  // Standout takes: top-level visible, ordered by appreciation, capped.
  const standoutRows = (
    await db
      .prepare(
        `SELECT id, handle, text, up FROM cannon_takes WHERE match_id = ?1 AND parent_id IS NULL AND status = 'visible' ORDER BY up DESC, created_at ASC LIMIT ?2`,
      )
      .bind(matchId, STANDOUT_CAP)
      .all()
  ).results as unknown as StandoutTake[];

  // Total top-level takes archived (for "N takes").
  const countRow = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM cannon_takes WHERE match_id = ?1 AND parent_id IS NULL AND status = 'visible'`,
    )
    .bind(matchId)
    .first<{ n: number }>();

  // Predictions: the GROUP BY counts (predictions/+server.ts math).
  const predRows = (
    await db
      .prepare('SELECT pick, COUNT(*) AS n FROM cannon_predictions WHERE match_id = ?1 GROUP BY pick')
      .bind(matchId)
      .all()
  ).results as unknown as Array<{ pick: string; n: number }>;
  const predictionCounts = { W: 0, D: 0, L: 0 };
  for (const r of predRows ?? []) {
    if (r.pick === 'W' || r.pick === 'D' || r.pick === 'L') predictionCounts[r.pick] = r.n;
  }

  // Mood arc: the captured phase snapshots (pre/ht/ft) in order.
  const arcRows = (
    await db
      .prepare('SELECT phase, avg, moods_json, n FROM cannon_gauge_arc WHERE match_id = ?1')
      .bind(matchId)
      .all()
  ).results as unknown as Array<{ phase: string; avg: number | null; moods_json: string | null; n: number }>;
  const arcByPhase = new Map(arcRows.map((a) => [a.phase, a]));
  const arc = ARC_PHASES.filter((p) => arcByPhase.has(p)).map((p) => {
    const row = arcByPhase.get(p)!;
    let moods: Record<string, number> = {};
    try { moods = row.moods_json ? JSON.parse(row.moods_json) : {}; } catch { moods = {}; }
    return { t: p, avg: row.avg, moods, n: row.n };
  });

  // Final gauge aggregate (the FT point) is the live aggregate at rollup time.
  const finalGauge = await readGaugeSnapshot(db, matchId);

  return buildLoreEntry({
    matchId,
    playedAt: match.kickoffUtc,
    opponent: match.opponent,
    opponentShort: match.opponentShort ?? '',
    venue: (match.venue as Venue) ?? 'H',
    comp: match.comp ?? '',
    score,
    events: match.events ?? [],
    predictionCounts,
    arc,
    finalGauge: { avg: finalGauge.avg, n: finalGauge.n },
    standoutTakes: (standoutRows ?? []).map((t) => ({ id: t.id, handle: t.handle, text: t.text, up: t.up })),
    takeCount: countRow?.n ?? 0,
    rolledAt,
  });
}

/**
 * The FT rollup (§3.2). Publish-first, then unconditional idempotent archive.
 *   - snapshot the gauge arc for the current phase (pre/ht/ft, idempotent);
 *   - if phase==='ft' && score!=null: if no lore entry exists, build+publish
 *     (log+skip on a failed verification); then ALWAYS archive whenever lore
 *     exists for the match (the self-heal).
 */
export async function cannonRollup(db: D1Database, nowMs: number): Promise<{ lorePublished: boolean; archived: boolean }> {
  const matchEnv = await getLatestFeed(db, 'cannon', 'match-live');
  const match = (matchEnv?.payload as MatchLivePayload | undefined) ?? null;
  if (!match) return { lorePublished: false, archived: false };

  // (a) Gauge-arc edge capture on the phases we surface in the arc.
  if (match.phase === 'pre' || match.phase === 'ht' || match.phase === 'ft') {
    await captureGaugeArc(db, match.matchId, match.phase, nowMs);
  }

  // (b) Rollup proper — only at FT with a real score.
  if (match.phase !== 'ft' || match.score == null) return { lorePublished: false, archived: false };

  const loreEnv = await getLatestFeed(db, 'cannon', 'lore');
  const existing = (loreEnv?.payload as LorePayload | undefined)?.entries ?? [];
  const hasEntry = existing.some((e) => e.matchId === match.matchId);

  let lorePublished = false;
  if (!hasEntry) {
    const entry = await buildLoreFromCapture(db, match, match.score, new Date(nowMs).toISOString());
    if (entry.verification.status === 'failed') {
      // A bad lore entry never reaches readers; the failure is visible in logs.
      console.error(
        `[cannon] lore rollup verification FAILED for ${match.matchId}:`,
        entry.verification.checks.filter((c) => c.status === 'fail').map((c) => c.kind),
      );
      // Not published, not archived — the match stays un-booked, thread live.
      return { lorePublished: false, archived: false };
    }
    const res = await publishFeed(db, {
      appSlug: 'cannon',
      feedId: 'lore',
      dataSchema: 'cannon.lore.v1',
      payload: { entries: [entry, ...existing] } satisfies LorePayload,
      source: { kind: 'manual', name: 'rollup-machine' },
      updatedAt: new Date(nowMs).toISOString(),
      nowMs,
    });
    lorePublished = res.changed;
  }

  // (c) ALWAYS archive when lore now exists for the match (publish-first +
  // unconditional idempotent archive = the self-heal; touches zero rows on re-run).
  const archive = await db
    .prepare('UPDATE cannon_takes SET archived_at = ?1 WHERE match_id = ?2 AND archived_at IS NULL')
    .bind(nowMs, match.matchId)
    .run();
  const archived = Boolean((archive as { meta?: { changes?: number } })?.meta?.changes);

  return { lorePublished, archived };
}

/** The KV surface the news cadence + budget need (subset of KVNamespace). */
interface NewsKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

/** Detect a usable KV (the orchestration tests stub CACHE as `{}`). */
function asNewsKv(cache: unknown): NewsKv | null {
  if (cache && typeof (cache as NewsKv).get === 'function' && typeof (cache as NewsKv).put === 'function') {
    return cache as NewsKv;
  }
  return null;
}

/**
 * News-cadence gate: returns true (and stamps the KV timestamp) when at least
 * NEWS_CADENCE_MS has elapsed since the last news run, decoupling news ingest
 * from the 5-minute match cron. With no usable KV (tests) it always allows.
 */
async function newsCadenceDue(kv: NewsKv | null, nowMs: number): Promise<boolean> {
  if (!kv) return true;
  try {
    const last = await kv.get(NEWS_LAST_RAN_KEY);
    const lastMs = last ? Number.parseInt(last, 10) || 0 : 0;
    if (nowMs - lastMs < NEWS_CADENCE_MS) return false;
    await kv.put(NEWS_LAST_RAN_KEY, String(nowMs), { expirationTtl: 48 * 60 * 60 });
    return true;
  } catch {
    // KV trouble must never block the rest of ingest — allow, fail open on the
    // cadence only (the cost CAP, not the cadence, is the hard spend ceiling).
    return true;
  }
}

/**
 * The default ledger recorder: every real summarise/verify call is written to
 * the central `ai_usage_events` table (appSlug='cannon', featureKey='news',
 * taskKey='summarise'|'verify', providerId='cloudflare-workers-ai',
 * modelId='cf-llama-3-1-8b' → @cf/meta/llama-3.1-8b-instruct pricing). This is
 * what surfaces Cannon's AI spend in /admin/ai's by-app and by-route breakdowns.
 */
function defaultNewsUsageRecorder(env: CannonIngestEnv): CannonNewsUsageRecorder {
  return (usage) =>
    recordAiUsageEvent(
      { DB: env.DB },
      {
        appSlug: 'cannon',
        featureKey: 'news',
        taskKey: usage.taskKey,
        providerId: 'cloudflare-workers-ai',
        modelId: 'cf-llama-3-1-8b',
        status: usage.status,
        inputText: usage.inputText,
        outputText: usage.outputText,
        latencyMs: usage.latencyMs,
      },
    );
}

export async function cannonIngest(
  env: CannonIngestEnv,
  deps: {
    provider?: FootballDataProvider | null;
    nowMs?: number;
    /** News gateway override for tests; `undefined` → resolve from env (manual-default). */
    newsGateway?: NewsGateway | null;
    /** Candidate override for tests; `undefined` → fetch from env (gated, [] by default). */
    newsCandidates?: RawCandidate[];
    /** AI usage recorder override for tests; `undefined` → write to ai_usage_events via env.DB. */
    recordAiUsage?: CannonNewsUsageRecorder;
  } = {},
): Promise<{ fixturesPublished: boolean; matchPublished: boolean; lorePublished: boolean; archived: boolean; newsPublished: boolean; contributionsPromoted: number }> {
  const db = env.DB;
  const nowMs = deps.nowMs ?? Date.now();
  const provider =
    deps.provider !== undefined
      ? deps.provider
      : env.CANNON_FOOTBALL_API_TOKEN
        ? createFootballDataProvider({ token: env.CANNON_FOOTBALL_API_TOKEN })
        : null;

  const fixturesEnv = await getLatestFeed(db, 'cannon', 'fixtures');
  if (!fixturesEnv) return { fixturesPublished: false, matchPublished: false, lorePublished: false, archived: false, newsPublished: false, contributionsPromoted: 0 };
  let fixtures = fixturesEnv.payload as FixturesPayload;

  let fixturesPublished = false;
  // Guard a malformed/missing updatedAt: Date.parse → NaN makes `NaN > REFRESH`
  // false, silently freezing fixtures forever. Treat an unparseable stamp as stale.
  const fixturesUpdatedAtMs = Date.parse(fixturesEnv.updatedAt);
  const fixturesAge = Number.isNaN(fixturesUpdatedAtMs) ? Infinity : nowMs - fixturesUpdatedAtMs;
  if (provider && fixturesAge > FIXTURES_REFRESH_MS) {
    const provided = await provider.fixtures();
    if (provided && provided.length > 0) {
      fixtures = mergeFixtures(fixtures, provided);
      const res = await publishFeed(db, {
        appSlug: 'cannon',
        feedId: 'fixtures',
        dataSchema: 'cannon.fixtures.v1',
        payload: fixtures,
        source: { kind: 'external-api', name: provider.name },
        updatedAt: new Date(nowMs).toISOString(),
        nowMs,
      });
      fixturesPublished = res.changed;
    }
  }

  const matchEnv = await getLatestFeed(db, 'cannon', 'match-live');
  const current = (matchEnv?.payload as MatchLivePayload | undefined) ?? null;

  let live: ProviderMatchState | null = null;
  const next = nextFixture(fixtures.fixtures, nowMs);
  if (provider && next) {
    const ko = Date.parse(next.kickoffUtc);
    // Only burn provider calls when a match is close or in play.
    if (nowMs >= ko - 90 * MIN && nowMs < ko + LIVE_GRACE_MS) {
      live = await provider.liveMatch(next);
    }
  }

  const planned = planMatchLive({ nowMs, fixtures, current, live });
  let matchPublished = false;
  if (planned) {
    const res = await publishFeed(db, {
      appSlug: 'cannon',
      feedId: 'match-live',
      dataSchema: 'cannon.match.v1',
      payload: planned,
      // Stale fast during a live window so clients poll eagerly; lazy otherwise.
      staleAfter: new Date(
        nowMs + (planned.phase === 'live' || planned.phase === 'ht' ? 2 * MIN : 6 * HOUR),
      ).toISOString(),
      source: live
        ? { kind: 'external-api', name: provider?.name }
        : { kind: 'manual', name: 'schedule-machine' },
      updatedAt: new Date(nowMs).toISOString(),
      nowMs,
    });
    matchPublished = res.changed;
  }

  // Fourth idempotent step: gauge-arc snapshot + FT rollup (publish-first +
  // unconditional idempotent archive). Reads the just-published match-live feed.
  const { lorePublished, archived } = await cannonRollup(db, nowMs);

  // Fifth idempotent step: AI-verified news gate (W1). Config-gated — resolves
  // to null in manual mode and no-ops, leaving editorial news intact. The live
  // (env-resolved) path is cadence-gated + cost-capped; explicit test overrides
  // bypass the cadence/budget so the orchestration tests drive it directly.
  const usingOverrides = deps.newsGateway !== undefined || deps.newsCandidates !== undefined;
  const resolvedBase = deps.newsGateway !== undefined ? deps.newsGateway : resolveNewsGateway(env);
  // Thread the central AI ledger through the gateway: every real summarise/verify
  // call lands in ai_usage_events, so Cannon's spend is visible in /admin/ai
  // (by-app + by-route). The ledger wrap sits OUTSIDE here but INSIDE the budget
  // meter below — so a cap-blocked (no model call) request is never billed.
  const recordAiUsage = deps.recordAiUsage ?? defaultNewsUsageRecorder(env);
  const baseGateway: NewsGateway | null = resolvedBase ? ledgerGateway(resolvedBase, recordAiUsage) : null;
  const kv = asNewsKv(env.CACHE);

  let gateway: NewsGateway | null = baseGateway;
  let candidates: RawCandidate[] = [];
  let runNews = true;

  if (usingOverrides) {
    candidates = deps.newsCandidates !== undefined ? deps.newsCandidates : await fetchCandidates(env);
  } else if (baseGateway) {
    // Live mode: only ingest news a few times an hour.
    runNews = await newsCadenceDue(kv, nowMs);
    if (runNews) {
      candidates = await fetchCandidates(env);
      // Wrap the gateway in the daily cost cap (KV-backed). With no KV the cap
      // is inert but the per-run ceiling in planCannonNews still bounds spend.
      if (kv) {
        const budget = new AiCallBudget(kv, DEFAULT_DAILY_AI_CALL_CAP, nowMs);
        gateway = meterGateway(baseGateway, budget, () =>
          console.warn('[cannon-news] cap-reached — daily AI call cap hit; holding remaining stories'),
        );
      }
    }
  } else {
    runNews = false; // manual mode, no gateway → still expire stale cards below
  }

  let newsPublished = false;
  if (runNews || !gateway) {
    // When there's no gateway we still call planCannonNews so it can EXPIRE
    // stale verified cards (a denied rumour shouldn't linger with the AI off).
    const res = await planCannonNews(db, nowMs, { gateway, candidates });
    newsPublished = res.published;
  }

  // Sixth step (W2): auto-verify pending fan contributions through the SAME
  // gateway. Only ever promotes safe content; uncertain/abuse stays pending.
  let contributionsPromoted = 0;
  if (baseGateway) {
    const verifyGateway = gateway ?? baseGateway;
    const { promoted } = await autoVerifyContributions(db, verifyGateway);
    contributionsPromoted = promoted;
  }

  return { fixturesPublished, matchPublished, lorePublished, archived, newsPublished, contributionsPromoted };
}
