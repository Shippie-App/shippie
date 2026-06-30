// ── Community (D1-backed) ────────────────────────────────────────────────────
export type Thread = 'MATCH' | 'ANALYSIS' | 'HISTORY' | 'TRANSFERS' | 'SEASON';
export type Heat = 'scorching' | 'warm' | 'cold';
/** Appreciation only — one positive signal, never a downvote. */
export type VoteDir = 'up' | null;
export type Mood = 'buzzing' | 'relieved' | 'anxious' | 'frustrated';
export type PredictionPick = 'W' | 'D' | 'L';
export type ReportReason = 'abuse' | 'spam' | 'off-topic' | 'other';

export interface Take {
  id: string;
  handle: string;
  thread: Thread;
  text: string;
  matchId: string | null;
  /** Set on a reply; top-level takes leave it null/undefined. */
  parentId?: string | null;
  up: number;
  /** Retained for seed compatibility; never surfaced as a signal. */
  down?: number;
  createdAt: number;
  myVote: VoteDir;
  /** Inlined on a top-level take in the list response. */
  replyCount?: number;
  replies?: Take[];
}

/** Open-moderation stub — a take hidden by community reports (no text/handle). */
export interface TakeStub {
  id: string;
  status: 'hidden';
  reason: 'reported';
  reportCount: number;
}

export interface GaugeSummary {
  avg: number | null;
  count: number;
  moods: Record<Mood, number>;
  mine: { rating: number | null; mood: Mood | null; moment: string | null } | null;
}

export interface PredictionSummary {
  counts: Record<PredictionPick, number>;
  total: number;
  /** % of fans picking a win, null until someone has picked. Never fabricated. */
  confidence: number | null;
  mine: PredictionPick | null;
}

// ── Season feeds (Feed Protocol payloads) ────────────────────────────────────
export type MatchPhase = 'idle' | 'pre' | 'live' | 'ht' | 'ft';
export type FixtureStatus = 'scheduled' | 'live' | 'ft' | 'postponed';
export type Availability = 'fit' | 'doubt' | 'injured' | 'suspended';
export type Difficulty = 'hard' | 'mid' | 'winnable';
export type ResultLetter = 'W' | 'D' | 'L';

export interface Score {
  home: number;
  away: number;
}

export interface Fixture {
  id: string;
  kickoffUtc: string;
  comp: string;
  opponent: string;
  opponentShort: string;
  venue: 'H' | 'A' | 'N';
  ground?: string | null;
  /** True when the date is known but the kick-off time is not. */
  timeTbc?: boolean;
  tv?: string | null;
  status: FixtureStatus;
  score?: Score | null;
  difficulty?: Difficulty;
  /**
   * The opponent's recent run going in (most recent last), shown only when
   * present — there is no live opponent-form feed, so absence means we say
   * nothing rather than fabricate.
   */
  opponentForm?: ResultLetter[];
}

export interface H2HMeeting {
  date: string;
  home: boolean;
  score: string;
  r: ResultLetter;
}

export interface H2HRecord {
  record: { w: number; d: number; l: number };
  recent: H2HMeeting[];
  insight: string;
  /**
   * An optional codex entry this fixture's history connects to — a real,
   * verified tie only (a famous past meeting against this opponent), never
   * invented. Audited by season-checks to resolve to an existing entry.
   */
  entryId?: string;
}

export interface FixturesFeed {
  season: string;
  club?: string;
  clubShort?: string;
  tablePosition?: number | null;
  fixtures: Fixture[];
  h2h?: Record<string, H2HRecord>;
  /**
   * When true, the fixture list is provisional (not yet officially released).
   * The UI shows a calm one-line banner to flag this honestly.
   */
  provisional?: boolean;
}

export interface MatchEvent {
  min: number;
  type: 'goal' | 'own-goal' | 'pen' | 'red' | 'yellow' | 'sub' | 'var' | 'note';
  player?: string;
  ours?: boolean;
  detail?: string;
}

export interface LastResult {
  matchId: string;
  label: string;
  opponent: string;
  opponentShort?: string;
  venue?: string;
  comp?: string;
  score: Score | null;
  playedAt?: string;
  postMatch?: string;
  /** A codex entry this result opens into (the club's history doorway). */
  entryId?: string;
}

export interface MatchFeed {
  phase: MatchPhase;
  matchId: string;
  kickoffUtc: string;
  comp?: string;
  opponent: string;
  opponentShort?: string;
  venue?: string;
  ground?: string | null;
  /** True when the date is known but the kick-off time is not. */
  timeTbc?: boolean;
  /** The broadcaster, when honestly known — optional, never guessed. */
  tv?: string | null;
  score: Score | null;
  minute: number | null;
  events: MatchEvent[];
  lineups?: unknown;
  preview?: { quote: string; confidence: number; keyBattle: string } | null;
  lastResult?: LastResult | null;
  /** Legacy match context hook. Kept in the feed shape, but not rendered in North Bank. */
  vaultHook?: { text: string; entryId?: string } | null;
  /** The crowd's read — an editorial verdict line for the collective-voice block. */
  crowdRead?: string | null;
}

export interface PlayerStory {
  /** Two-sentence wiki-style introduction. */
  lede: string;
  chapters: Array<{ title: string; text: string }>;
  timeline: Array<{ year: string; event: string }>;
  honours: string[];
  /** The terrace's name for him (e.g. Saka — "Starboy"). */
  terraceName?: string;
  factFile: { born: string; signed: string };
}

/** One Arsenal season for a player. Only publish rows sourced from a verified
 * player-stat table; the bundled squad seed deliberately omits these figures. */
export interface SeasonStat {
  season: string;
  club?: string;
  comp?: string;
  apps: number;
  goals: number;
  /** Optional — only when verified. Historical all-comps assists are hard to
   *  source reliably, so the season log shows apps + goals (both verified) and
   *  omits assists rather than display an unverified number. */
  assists?: number;
  /** Optional — keepers only, and only when verified. The keeper season log
   *  shows apps + clean sheets (a goalkeeper's honest second metric) instead of
   *  goals; a row with no verified figure shows apps alone rather than fabricate.
   *  Audited: 0 ≤ cleanSheets ≤ apps. */
  cleanSheets?: number;
  verified?: boolean;
  /** Deprecated legacy flag. Kept so the audit catches old cached/title rows. */
  fiction?: boolean;
  /** Present when this season was NOT spent at Arsenal (a loan or other move).
   *  Such a row shows the label instead of Arsenal apps/goals and is excluded
   *  from the Arsenal-career total. `club` only when genuinely known. */
  away?: { label: string; club?: string };
}

export interface Player {
  id: string;
  num: number;
  name: string;
  full: string;
  nat: string;
  pos: string;
  group: string;
  availability: Availability;
  availabilityNote?: string | null;
  /**
   * Verified Arsenal headline figures. Optional and not used by the bundled
   * squad seed; current-season numbers should be derived from the club table
   * instead of duplicated per player.
   */
  stats?: { apps: number; goals: number; assists: number; rating: number };
  /**
   * A recent signing/promotion with no verified Arsenal stat line yet. When
   * present (and `stats`/`seasons` absent), the profile shows a calm
   * "New to Arsenal" line instead of fabricated figures, and the squad card
   * omits the rating badge. `loan: true` reads "On loan from …".
   */
  arrival?: { year: string; from: string; loan?: boolean };
  /** Arsenal seasons, newest-first, only when supplied by a verified stats feed. */
  seasons?: SeasonStat[];
  form?: ResultLetter[];
  note?: string;
  story?: PlayerStory;
  /** Shared codex ID (`person:<slug>`) so the bible can link to the live page. */
  personId?: string;
  /**
   * Historical/deprecated. The shipped app does not publish synthetic player
   * ratings; old cached feeds are stripped before render.
   */
  ratings?: PlayerRatings;
}

export interface PlayerRatings {
  overall: number;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
}

export interface SquadFeed {
  season: string;
  players: Player[];
}

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  /** Present on legacy link items. Absent on verified-summary cards. */
  url?: string;
  source: string;
  publishedAt: string;
  tag?: string;
  /**
   * True when this item is a multi-source verified summary card. The summary
   * IS the content — no outbound link is shown. Only displayed when
   * `sources >= 2` (the minimum for honest provenance).
   */
  verified?: boolean;
  /**
   * Number of sources backing a verified summary card. Only meaningful when
   * `verified === true`. Not fabricated for legacy items.
   */
  sources?: number;
}

// ── Today Lead Dispatch (the Arsenal morning paper under the red header) ──────

/** Which lane / surface a Today brief belongs to. */
export type TodayCategory = 'lead' | 'players' | 'transfers' | 'club' | 'match' | 'international';

/**
 * Provenance-honest certainty. The label is never "AI" and never "confirmed"
 * unless the claim is official Arsenal/competition/fixture truth.
 *   official    — official Arsenal/competition/fixture truth only.
 *   verified    — ≥2 independent sources, faithfulness passed (still not "confirmed").
 *   reported    — one reputable source reports it and the summary passed a faithfulness check.
 *   developing  — useful but incomplete context.
 *   unconfirmed — transfer/rumour content surfaced but carefully labelled.
 */
export type TodayCertainty = 'official' | 'verified' | 'reported' | 'developing' | 'unconfirmed';

/** The North Bank room a discussion route lands in (matches TerraceScreen rooms). */
export type TodayDiscussionRoom = 'match' | 'TRANSFERS' | 'SEASON' | 'ANALYSIS' | 'all';

export interface TodayBriefItem {
  id: string;
  category: TodayCategory;
  title: string;
  /** One-line / two-line scan text. */
  summary: string;
  /** Expanded summary shown in the overlay. No "AI" wording. */
  body?: string;
  certainty: TodayCertainty;
  /** Display provenance, e.g. "Arsenal.com" or "BBC Sport + 2". */
  source: string;
  /** Source count when known; never fabricated. */
  sources?: number;
  /**
   * When this item is an aggregated lane/report, the number of underlying
   * stories. The UI uses it only as a quiet "N updates" hint.
   */
  storyCount?: number;
  publishedAt: string;
  updatedAt?: string;
  discussionRoom: TodayDiscussionRoom;
  related?: Array<{ kind: 'player' | 'match' | 'entry' | 'tag'; id: string; label: string }>;
}

export interface TodayDispatch {
  id: string;
  /** YYYY-MM-DD in Europe/London. */
  date: string;
  /** ISO instant the dispatch was last assembled. */
  updatedAt: string;
  lead: TodayBriefItem;
  /** Display order. The homepage shows the first 5; overflow opens in the report sheet. */
  lanes: TodayBriefItem[];
  /** Optional wire of items refreshed today, newest first. The homepage shows the first 5. */
  changes?: TodayBriefItem[];
  /** Additional sourced items for the expanded report sheet. */
  more?: TodayBriefItem[];
}

export interface NewsFeed {
  items: NewsItem[];
  /**
   * The Today Lead Dispatch. Optional + nullable at the transport boundary:
   * old feeds may omit it or carry `null`, but the client merges the bundled
   * seed back in so stale platform payloads cannot drag the homepage backwards.
   */
  today?: TodayDispatch | null;
}

// ── Glossary (plain UK-English words and chants for newcomers) ───────────────

/**
 * One verified glossary item — a plain-English answer to "what does X mean?"
 * or a short note on a terrace chant.
 * `short` is the one-line gloss (shown on the closed row); `body` is the 1–2
 * honest sentences revealed on expand. Seeded terms are always verified; a
 * fan-submitted answer arrives via the feed only once it has been vetted.
 */
export interface GlossaryTerm {
  kind?: 'term' | 'chant';
  term: string;
  short: string;
  body: string;
  verified: true;
}

export interface GlossaryFeed {
  terms: GlossaryTerm[];
}

export interface Trophy {
  year: string;
  title: string;
  note: string;
  gold: boolean;
}

export interface RecentResult {
  opp: string;
  score: string;
  r: ResultLetter;
  home: boolean;
  comp?: string;
  stage?: string;
  date: string;
  xg?: string;
  shots?: number;
  poss?: number;
}

export interface ClubFeed {
  lastSeason?: {
    label: string;
    row: { p: number; w: number; d: number; l: number; pts: number };
    headline: string;
    headlineStats: Array<{ v: string; l: string }>;
    /** The run-in across ALL competitions, most recent first. */
    last10: Array<{ r: ResultLetter; comp: string; opp: string; home: boolean; stage?: string }>;
    keyMetrics: Array<{ l: string; v: string; s: string }>;
    scorers: Record<'goals' | 'assists', Array<{ n: string; v: number }>>;
    results: RecentResult[];
  };
  trophies: Trophy[];
  thisDay?: Record<string, { year: string; text: string; entryId?: string }>;
}

// ── Codex (the explorable bible) ─────────────────────────────────────────────
export type CodexKind = 'trophy' | 'season' | 'legend';
export type Continuity = 'historical' | 'sanctioned-fiction';
export type CheckKind = 'schema' | 'graph' | 'temporal' | 'claim-backing' | 'fact-checker';
export type VerificationStatus = 'draft' | 'failed' | 'verified';

export interface Claim {
  id: string;
  text: string;
  sources: string[];
}

export interface CodexLink {
  id: string;
  label: string;
}

export interface CodexVerification {
  status: VerificationStatus;
  contentHash: string;
  verifiedAt?: string;
  expiresAt?: string;
  sources?: number;
  checks: Array<{ kind: CheckKind; status: 'pass' | 'fail'; artifact?: string }>;
}

/** Authored shape (codex.source.json) carries everything EXCEPT verification. */
export interface CodexEntry {
  id: string;
  kind: CodexKind;
  continuity: Continuity;
  title: string;
  subtitle?: string;
  hero?: { stat?: string; label?: string };
  lede: string;
  chapters: Array<{ title: string; text: string; claim?: string }>;
  timeline: Array<{ year: string; event: string; claim?: string }>;
  facts: Array<{ label: string; value: string; claim?: string }>;
  links: CodexLink[];
  tags: string[];
  aliases?: string[];
  claims: Claim[];
  /** Present ONLY in generated output (codex.json), derived by verify-codex. */
  verification?: CodexVerification;
}

export interface CodexFeed {
  entries: CodexEntry[];
  /** Old/renamed/merged ids → current id. */
  redirects?: Record<string, string>;
}

/**
 * A read-derived view of one calendar year across the club's history — folded
 * on demand from the codex timelines, never stored. A notable year carries the
 * moments that touched it (each opening back into its source entry); a quiet
 * year folds to nothing and renders as a clean stub. Nothing is fabricated:
 * `highlights` are only the timeline events that genuinely name this year.
 */
export interface YearView {
  year: string;
  /** One honest line; "" when quiet. */
  summary: string;
  highlights: Array<{ event: string; entryId: string; entryTitle: string }>;
  /** Unique entry ids that contributed a highlight — the entries to open. */
  relatedEntryIds: string[];
  /** True when nothing in the Vault folds to this year. */
  quiet: boolean;
}

// ── Match lore (the post-FT, audited club-memory feed) ───────────────────────

/** A single phase-bucketed Gauge sample, captured kickoff→FT (§3.3). */
export interface LoreMoodSample {
  t: 'pre' | 'ht' | 'ft';
  avg: number;
  moods: Record<Mood, number>;
  n: number;
}

/** A frozen, top-appreciated take copied into the lore entry at FT. */
export interface LoreStandoutTake {
  id: string;
  handle: string;
  text: string;
  up: number;
}

export interface LoreVerificationCheck {
  kind: string;
  status: 'pass' | 'fail';
}

export interface LoreVerification {
  status: 'verified' | 'failed';
  contentHash: string;
  rolledAt: string;
  checks: LoreVerificationCheck[];
}

/**
 * One match, put in the book — result + the sentiment the provider can never
 * give us (what fans called, how the mood swung, the standout takes). Every
 * number is derived from captured data, never re-typed (§value 1). Field names
 * are the byte-for-byte rollup contract.
 */
export interface LoreEntry {
  matchId: string;
  kind: 'match-lore';
  playedAt: string;
  opponent: string;
  opponentShort: string;
  venue: 'H' | 'A' | 'N';
  comp: string;
  result: {
    score: Score;
    r: ResultLetter;
    events: MatchEvent[];
  };
  prediction: {
    counts: Record<PredictionPick, number>;
    total: number;
    /** Plurality pick — null on a tie or zero predictions. */
    called: PredictionPick | null;
    /** called === result.r — null when called is null. */
    correct: boolean | null;
    /** counts.W/total %, the headline — null on zero. */
    confidence: number | null;
  };
  moodArc: {
    samples: LoreMoodSample[];
    final: { avg: number; dominant: Mood; n: number };
  };
  standoutTakes: LoreStandoutTake[];
  summary: string;
  takeCount: number;
  /** Non-real demo entry — badged "sample", excluded from every aggregate. */
  illustrative?: boolean;
  verification: LoreVerification;
}

export interface LoreFeed {
  entries: LoreEntry[];
}

/** A single H2H metric, carrying its own sample-size honesty (§6.4). */
export interface H2HMetric {
  /** The numeric headline (a %), or null when there is nothing honest to show. */
  value: number | null;
  /** Entries the metric was folded over. */
  n: number;
  /**
   * 'none' — no data yet (n===0); 'raw' — show the raw fraction, never a bare
   * percent (1≤n<3); 'ok' — the percent is allowed (n≥3); 'off' — provider
   * feature unavailable (e.g. no events for the reaction curve).
   */
  caveat: 'none' | 'raw' | 'ok' | 'off';
  /** A human label for the raw fraction ("3 of 4"), present when caveat==='raw'. */
  fraction?: string;
}

/** The proprietary, sentiment-based head-to-head for one opponent (§6). */
export interface H2HInsight {
  opponent: string;
  /** Lore entries (non-illustrative) folded for this opponent. */
  n: number;
  record: { w: number; d: number; l: number };
  /** Prediction calibration % — how often the North Bank called it right. */
  calibration: H2HMetric;
  /** Dominant final mood per venue, weighted by sample size. */
  mood: {
    home: { mood: Mood | null; share: number | null; n: number };
    away: { mood: Mood | null; share: number | null; n: number };
  };
  /** Mood + recovery after conceding first — provider-on only (§6.3). */
  reaction: {
    metric: H2HMetric;
    /** Dominant mood at the phase after the concession, when available. */
    mood: Mood | null;
    /** How many of the conceded-first games we recovered (W or D). */
    recovered: number;
    conceded: number;
  };
}
