/**
 * Now — the answer to "what's happening with Arsenal right now?"
 *
 * One hero surface driven by the match-live feed's phase machine:
 *   pre   → scoreboard countdown, crowd prediction, calendar reminder
 *   live  → scoreline, minute, events timeline (goal bursts + floodlights)
 *   ht    → same, paused
 *   ft    → result + the Gauge
 *   idle  → next match countdown, last result + fan mood, news, this-day
 *
 * Fact meets fiction: every factual block carries the fans' temperature
 * beside it — crowd confidence under the fixture, the terrace mood under
 * the last result, the gauge over the final score.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EmptyNote, PHASE_LABEL, Rule, ScoreLine, StaleBadge } from '../components/chrome';
import { Floodlight, fireGoalBurst, haptic } from '../components/Floodlight';
import { GaugePanel } from '../components/Gauge';
import { PredictionStrip } from '../components/PredictionStrip';
import { WatchChip } from '../components/WatchChip';
import { FEEDS, headlineKey, useFeed } from '../lib/feeds';
import { addToCalendar } from '../lib/ics';
import { broadcastMatchStarting, broadcastScoreUpdated } from '../lib/intents';
import { aggregateH2H } from '../lib/lore';
import { countdownTo, fixtureTimeLabel, thisDayKey } from '../lib/matchday';
import { championsMemoryFromClub } from '../lib/verifiedChampions';
import type {
  ClubFeed,
  Fixture,
  H2HInsight,
  LoreEntry,
  MatchEvent,
  MatchFeed,
  Player,
  TodayBriefItem,
  TodayCertainty,
  TodayDispatch,
} from '../lib/types';

const pad = (n: number) => String(n).padStart(2, '0');

// ── Collective H2H read (pre/idle only) ──────────────────────────────────────
/**
 * One calm sentence summarising what the loaded lore says about an opponent.
 * Uses the same data the H2HFeel panel in MatchDetail unfolds — just the
 * headline, not the full card. Gate: insight.n === 0 → return null (nothing).
 */
function h2hHeadline(insight: H2HInsight): string | null {
  if (insight.n === 0) return null;
  const { n, record, calibration, mood } = insight;
  const gamesWord = n === 1 ? 'game' : 'games';
  // Primary clause: the W/D/L record across n meetings.
  let sentence = `Across ${n} ${gamesWord} in the book: ${record.w}W ${record.d}D ${record.l}L`;
  // Append the dominant home or away mood when present.
  const homeMood = mood.home.mood;
  const awayMood = mood.away.mood;
  if (homeMood && awayMood && homeMood !== awayMood) {
    sentence += ` — at home the North Bank runs ${homeMood}, away ${awayMood}`;
  } else if (homeMood || awayMood) {
    sentence += ` — the North Bank tends to run ${homeMood ?? awayMood}`;
  }
  // Append calibration read if we have enough calls (caveat 'ok').
  if (calibration.caveat === 'ok' && calibration.value !== null) {
    sentence += `. Called right ${calibration.value}% of the time (${calibration.n} game${calibration.n === 1 ? '' : 's'})`;
  } else if (calibration.caveat === 'raw' && calibration.fraction) {
    sentence += `. Called right ${calibration.fraction} — too early to call a trend`;
  }
  // Ensure it ends with a period.
  if (!sentence.endsWith('.')) sentence += '.';
  return sentence;
}

const H2HReadBlock = ({ entries, opponent }: { entries: LoreEntry[]; opponent: string }) => {
  const insight = aggregateH2H(entries, opponent);
  const headline = h2hHeadline(insight);
  if (!headline) return null;
  return (
    <>
      <Rule label="The read" accent="var(--gold)" />
      <blockquote className="oracle h2h-now-read">
        <p>{headline}</p>
      </blockquote>
    </>
  );
};

// ── Countdown ────────────────────────────────────────────────────────────────
const CountdownBlock = ({ kickoffUtc }: { kickoffUtc: string }) => {
  const [now, setNow] = useState(() => Date.now());
  const cd = countdownTo(kickoffUtc, now);

  useEffect(() => {
    // Tick every second inside 24h (the scoreboard moment), per minute beyond.
    const fast = cd.totalMs < 86_400_000;
    const id = setInterval(() => setNow(Date.now()), fast ? 1000 : 60_000);
    return () => clearInterval(id);
  }, [cd.totalMs < 86_400_000]);

  if (cd.totalMs <= 0) {
    return <div className="countdown countdown--zero">Kick-off</div>;
  }
  if (cd.days > 0) {
    return (
      <div className="countdown">
        <span className="countdown-cell">
          <strong>{cd.days}</strong>
          <em>day{cd.days === 1 ? '' : 's'}</em>
        </span>
        <span className="countdown-cell">
          <strong>{pad(cd.hours)}</strong>
          <em>hrs</em>
        </span>
        <span className="countdown-cell">
          <strong>{pad(cd.minutes)}</strong>
          <em>min</em>
        </span>
      </div>
    );
  }
  return (
    <div className="countdown countdown--close">
      <span className="countdown-cell">
        <strong>{pad(cd.hours)}</strong>
        <em>hrs</em>
      </span>
      <span className="countdown-cell">
        <strong>{pad(cd.minutes)}</strong>
        <em>min</em>
      </span>
      <span className="countdown-cell">
        <strong key={cd.seconds} className="tick">
          {pad(cd.seconds)}
        </strong>
        <em>sec</em>
      </span>
    </div>
  );
};

// ── Events timeline ──────────────────────────────────────────────────────────
const EVENT_GLYPH: Record<MatchEvent['type'], string> = {
  goal: '●',
  'own-goal': '◐',
  pen: '◉',
  red: '▮',
  yellow: '▯',
  sub: '⇄',
  var: 'VAR',
  note: '·',
};

/** Match an event's player string to a squad member for cross-linking. */
function squadMatch(players: Player[], name?: string): Player | null {
  if (!name) return null;
  const lower = name.toLowerCase();
  return (
    players.find((p) => lower.includes(p.full.toLowerCase()) || lower.includes(p.name.toLowerCase())) ??
    null
  );
}

const EventsTimeline = ({
  events,
  players,
  onOpenPlayer,
}: {
  events: MatchEvent[];
  players: Player[];
  onOpenPlayer: (id: string) => void;
}) => {
  if (events.length === 0) return <EmptyNote>No events yet. Hold tight.</EmptyNote>;
  return (
    <ol className="events">
      {[...events]
        .sort((a, b) => b.min - a.min)
        .map((e, i) => {
          const linked = e.ours ? squadMatch(players, e.player) : null;
          return (
            <li key={i} className={`event${e.ours ? ' event--ours' : ''}`}>
              <span className="event-min">{e.min}&prime;</span>
              <span className={`event-glyph event-glyph--${e.type}`}>{EVENT_GLYPH[e.type]}</span>
              <span className="event-body">
                {linked ? (
                  <button className="player-link" onClick={() => onOpenPlayer(linked.id)}>
                    {e.player}
                  </button>
                ) : (
                  (e.player ?? e.detail ?? e.type)
                )}
                {e.player && e.detail ? <em> — {e.detail}</em> : null}
              </span>
            </li>
          );
        })}
    </ol>
  );
};

const ChampionsPinnedCard = ({
  lastSeason,
  onOpenEntry,
}: {
  lastSeason: ClubFeed['lastSeason'];
  onOpenEntry?: (id: string) => void;
}) => {
  const memory = championsMemoryFromClub(lastSeason);
  if (!memory) return null;
  return (
    <>
      <Rule label="Pinned" accent="var(--gold)" />
      <section className="champions-card champions-card--pinned" aria-label="Champions summary">
        <span className="champions-label">{memory.label}</span>
        <h2 className="champions-headline">{memory.title}</h2>
        <p className="champions-fan-note">{memory.note}</p>
        <div className="champions-stats champions-stats--pinned">
          {memory.stats.map((s) => (
            <span key={s.l}>
              <strong>{s.v}</strong>
              <em>{s.l}</em>
            </span>
          ))}
        </div>
        <p className="champions-scorers champions-scorers--pinned">
          League goals: {memory.scorers.map((p) => `${p.n} ${p.v}`).join(' · ')}
        </p>
        <p className="champions-fan-detail">{memory.detail}</p>
        {onOpenEntry && (
          <button className="champions-more" onClick={() => onOpenEntry(memory.entryId)}>
            Relive the title season →
          </button>
        )}
      </section>
    </>
  );
};

// ── Today Lead Dispatch — the Arsenal morning paper under the red header ──────
/**
 * A calm, compact briefing: one lead read, three lanes (Players, Transfers,
 * Club), and an optional "Latest changes" wire. No replies/composer here —
 * deeper discussion lives in the North Bank tab and in report detail sheets.
 */
const CERTAINTY_LABEL: Record<TodayCertainty, string> = {
  official: 'Official',
  verified: 'Verified',
  reported: 'Reported',
  developing: 'Developing',
  unconfirmed: 'Unconfirmed',
};

const LANE_LABEL: Record<string, string> = {
  players: 'Players',
  transfers: 'Transfers',
  club: 'Club',
  lead: 'Lead report',
  match: 'Match',
  international: 'Gunners abroad',
};

/** Provenance line, honesty-gated: "Verified · 3 sources" only when ≥2 back it. */
function provenanceLine(item: TodayBriefItem): string {
  const label = CERTAINTY_LABEL[item.certainty];
  if (item.certainty === 'verified' && typeof item.sources === 'number' && item.sources >= 2) {
    return `${label} · ${item.sources} sources`;
  }
  return `${label} · ${item.source}`;
}

/** A change-wire row's time, in Europe/London (the club's clock). */
function changeTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  try {
    return new Date(t).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/London',
    });
  } catch {
    return '';
  }
}

const TodayBriefOverlay = ({
  item,
  onClose,
  onOpenMatch,
  onOpenPlayer,
  onOpenEntry,
}: {
  item: TodayBriefItem;
  onClose: () => void;
  onOpenMatch: (matchId: string) => void;
  onOpenPlayer: (playerId: string) => void;
  onOpenEntry?: (entryId: string) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const body = item.body ?? item.summary;
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sheet = (
    <div className="today-overlay-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="today-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="today-overlay-top">
          <span className="today-overlay-kicker">{LANE_LABEL[item.category] ?? item.category}</span>
          <button className="today-overlay-close" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        <h2 className="today-overlay-title">{item.title}</h2>
        <div className="today-overlay-body">
          {body.split(/\n{2,}/).map((paragraph, i) => (
            <p key={i}>{paragraph}</p>
          ))}
        </div>
        <p className={`today-prov today-cert--${item.certainty}`}>
          <span className="today-prov-mark" aria-hidden="true">◆</span>
          {provenanceLine(item)}
        </p>
        {item.related && item.related.length > 0 && (
          <div className="today-related">
            {item.related.map((r) => {
              if (r.kind === 'match') {
                return (
                  <button key={r.id} className="today-related-link" onClick={() => onOpenMatch(r.id)}>
                    {r.label}
                  </button>
                );
              }
              if (r.kind === 'player') {
                return (
                  <button key={r.id} className="today-related-link" onClick={() => onOpenPlayer(r.id)}>
                    {r.label}
                  </button>
                );
              }
              if (r.kind === 'entry' && onOpenEntry) {
                return (
                  <button key={r.id} className="today-related-link" onClick={() => onOpenEntry(r.id)}>
                    {r.label}
                  </button>
                );
              }
              return (
                <span key={r.id} className="today-related-tag">
                  {r.label}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
  return createPortal(sheet, document.body);
};

// Collapse by id AND by normalised headline so the read report never shows the
// same story twice — even when the lead is echoed in a lane or two dispatch
// items carry the same headline under different ids (the "duplicate headlines"
// the report previously showed, since the old dedup was id-only).
export function uniqueTodayItems(items: TodayBriefItem[]): TodayBriefItem[] {
  const seenIds = new Set<string>();
  const seenHeadlines = new Set<string>();
  const out: TodayBriefItem[] = [];
  for (const item of items) {
    const hk = headlineKey(item.title, item.source);
    if (seenIds.has(item.id) || seenHeadlines.has(hk)) continue;
    seenIds.add(item.id);
    seenHeadlines.add(hk);
    out.push(item);
  }
  return out;
}

const TODAY_GROUP_ORDER: TodayBriefItem['category'][] = [
  'lead',
  'match',
  'players',
  'international',
  'transfers',
  'club',
];

const TodayReportOverlay = ({
  items,
  onClose,
  onOpenItem,
}: {
  items: TodayBriefItem[];
  onClose: () => void;
  onOpenItem: (item: TodayBriefItem) => void;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const groups = TODAY_GROUP_ORDER
    .map((category) => ({ category, items: items.filter((item) => item.category === category) }))
    .filter((group) => group.items.length > 0);

  const sheet = (
    <div className="today-overlay-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="today-overlay today-report"
        role="dialog"
        aria-modal="true"
        aria-label="Today's Cannon report"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="today-overlay-top">
          <span className="today-overlay-kicker">Today's report</span>
          <button className="today-overlay-close" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        <h2 className="today-overlay-title">Everything worth knowing today</h2>
        <div className="today-report-proof">
          <strong>Shippie verified pipeline</strong>
          <span>Live cards are summarised, checked against the raw reports, and published only with two independent sources.</span>
        </div>
        <div className="today-report-groups">
          {groups.map((group) => (
            <section key={group.category} className="today-report-group">
              <h3>{LANE_LABEL[group.category] ?? group.category}</h3>
              <div className="today-report-list">
                {group.items.map((item) => {
                  const detail = (item.body ?? item.summary).replace(/\s+/g, ' ').trim();
                  return (
                    <button key={item.id} className="today-report-item" onClick={() => onOpenItem(item)}>
                      <span className="today-report-item-title">{item.title}</span>
                      <span className="today-report-item-summary">{item.summary}</span>
                      {detail && detail !== item.summary && (
                        <span className="today-report-item-detail">{detail}</span>
                      )}
                      <span className={`today-prov today-prov--mini today-cert--${item.certainty}`}>
                        {provenanceLine(item)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
  return createPortal(sheet, document.body);
};

const TodayDispatchBlock = ({
  today,
  onOpenMatch,
  onOpenPlayer,
  onOpenEntry,
}: {
  today: TodayDispatch;
  onOpenMatch: (matchId: string) => void;
  onOpenPlayer: (playerId: string) => void;
  onOpenEntry?: (entryId: string) => void;
}) => {
  const [open, setOpen] = useState<TodayBriefItem | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const lanes = today.lanes.slice(0, 5);
  const changes = (today.changes ?? []).slice(0, 5);
  const allItems = uniqueTodayItems([today.lead, ...today.lanes, ...(today.changes ?? []), ...(today.more ?? [])]);
  const visibleIds = new Set([today.lead.id, ...lanes.map((l) => l.id), ...changes.map((c) => c.id)]);
  const overflowCount = allItems.filter((item) => !visibleIds.has(item.id)).length;
  const worldWatch = allItems.find((item) => item.category === 'international' && !visibleIds.has(item.id)) ?? null;
  const reportCount = allItems.length;

  return (
    <>
      <Rule
        label="Today"
        right={
          <>
            {today.updatedAt && (
              <span className="today-updated">Updated {changeTime(today.updatedAt)}</span>
            )}
            <StaleBadge />
          </>
        }
      />

      <button className="today-lead" onClick={() => setOpen(today.lead)}>
        <span className="today-lead-label">Lead report</span>
        <span className="today-lead-title">{today.lead.title}</span>
        <span className="today-lead-summary">{today.lead.summary}</span>
        <span className={`today-prov today-cert--${today.lead.certainty}`}>
          <span className="today-prov-mark" aria-hidden="true">◆</span>
          {provenanceLine(today.lead)}
        </span>
      </button>

      {lanes.length > 0 && (
        <div className="today-lanes">
          {lanes.map((lane) => (
            <button key={lane.id} className="today-lane" onClick={() => setOpen(lane)}>
              <span className="today-lane-label">
                {LANE_LABEL[lane.category] ?? lane.category}
              </span>
              {lane.storyCount && lane.storyCount > 1 ? (
                <span className="today-lane-count">{lane.storyCount} updates</span>
              ) : null}
              <span className="today-lane-title">{lane.title}</span>
              <span className={`today-prov today-prov--mini today-cert--${lane.certainty}`}>
                {CERTAINTY_LABEL[lane.certainty]}
              </span>
            </button>
          ))}
        </div>
      )}

      {worldWatch && (
        <button className="today-worldwatch" onClick={() => setOpen(worldWatch)}>
          <span className="today-worldwatch-label">Gunners abroad</span>
          <span className="today-worldwatch-title">{worldWatch.title}</span>
          <span className="today-worldwatch-summary">{worldWatch.summary}</span>
        </button>
      )}

      {changes.length > 0 && (
        <>
          <Rule label="Latest changes" />
          <ul className="today-changes">
            {changes.map((c) => (
              <li key={c.id}>
                <button className="today-change" onClick={() => setOpen(c)}>
                  <span className="today-change-time">{changeTime(c.publishedAt)}</span>
                  <span className="today-change-title">{c.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {reportCount > 1 && (
        <button className="today-full-report" onClick={() => setReportOpen(true)}>
          <span>Open today's report</span>
          <em>{overflowCount > 0 ? `${overflowCount} more` : `${reportCount} items`}</em>
        </button>
      )}

      {open && (
        <TodayBriefOverlay
          item={open}
          onClose={() => setOpen(null)}
          onOpenMatch={(id) => {
            setOpen(null);
            onOpenMatch(id);
          }}
          onOpenPlayer={(id) => {
            setOpen(null);
            onOpenPlayer(id);
          }}
          onOpenEntry={(id) => {
            setOpen(null);
            onOpenEntry?.(id);
          }}
        />
      )}

      {reportOpen && (
        <TodayReportOverlay
          items={allItems}
          onClose={() => setReportOpen(false)}
          onOpenItem={(item) => {
            setReportOpen(false);
            setOpen(item);
          }}
        />
      )}
    </>
  );
};

// ── The screen ───────────────────────────────────────────────────────────────
export const NowScreen = ({
  onOpenMatch,
  onOpenTerrace,
  onOpenPlayer,
  onOpenEntry,
}: {
  onOpenMatch: (matchId: string) => void;
  onOpenTerrace: () => void;
  onOpenPlayer: (id: string) => void;
  onOpenEntry?: (id: string) => void;
}) => {
  const isLivePhase = (m: MatchFeed) => m.phase === 'live' || m.phase === 'ht';
  // Poll cadence follows the phase: eager when live, gentle on matchday, lazy otherwise.
  const [pollMs, setPollMs] = useState<number>(0);
  const match = useFeed(FEEDS.match, pollMs);
  const fixtures = useFeed(FEEDS.fixtures);
  const news = useFeed(FEEDS.news);
  const club = useFeed(FEEDS.club);
  const squad = useFeed(FEEDS.squad);
  const codex = useFeed(FEEDS.codex);
  const lore = useFeed(FEEDS.lore);
  const m = match.data;
  const heroRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const next = isLivePhase(m) ? 45_000 : m.phase === 'pre' ? 180_000 : 0;
    setPollMs(next);
  }, [m.phase]);

  // Cross-app intents + the goal salvo when OUR score moves.
  const prevScore = useRef<string | null>(null);
  const prevOurs = useRef<number>(-1);
  const announcedLive = useRef<string | null>(null);
  useEffect(() => {
    if (isLivePhase(m) && announcedLive.current !== m.matchId) {
      announcedLive.current = m.matchId;
      broadcastMatchStarting(m.matchId, m.opponent, m.kickoffUtc);
    }
    if (m.score) {
      // Arsenal's goals are score.away at an away fixture — celebrate OURS, not theirs.
      const ours = m.venue === 'A' ? m.score.away : m.score.home;
      const key = `${m.matchId}:${m.score.home}-${m.score.away}`;
      if (prevScore.current && prevScore.current !== key) {
        broadcastScoreUpdated(m.matchId, m.score.home, m.score.away, m.minute);
      }
      if (prevOurs.current >= 0 && ours > prevOurs.current && isLivePhase(m)) {
        fireGoalBurst(heroRef.current);
        haptic(30);
      }
      prevScore.current = key;
      prevOurs.current = ours;
    } else {
      prevOurs.current = -1;
    }
  }, [m.matchId, m.score?.home, m.score?.away, m.phase]);

  const thisDay = useMemo(() => club.data.thisDay?.[thisDayKey()] ?? null, [club.data]);

  // "From the archive" — a calm, single-row on-ramp from the idle Now screen.
  // One verified
  // entry, rotated by the day so it feels fresh without being random on every
  // render, deep-linking into the entry via onOpenEntry.
  const vaultPick = useMemo(() => {
    const verified = codex.data.entries.filter((e) => e.verification?.status === 'verified');
    if (verified.length === 0) return null;
    const dayIndex = Math.floor(Date.now() / 86_400_000) % verified.length;
    return verified[dayIndex];
  }, [codex.data]);

  const heroFixture: Fixture = {
    id: m.matchId,
    kickoffUtc: m.kickoffUtc,
    comp: m.comp ?? '',
    opponent: m.opponent,
    opponentShort: m.opponentShort ?? m.opponent.slice(0, 3).toUpperCase(),
    venue: (m.venue as Fixture['venue']) ?? 'H',
    ground: m.ground,
    status: 'scheduled',
    timeTbc: m.timeTbc,
  };

  const venueLabel =
    m.venue === 'H' ? 'Home · Emirates Stadium' : m.venue === 'A' ? 'Away' : m.ground ?? 'Neutral venue';

  // Broadcaster: the match-live feed may not carry it, so fall back to the
  // matching fixture. Never guessed — null when neither knows (§watch-chip).
  const resolvedTv = useMemo<string | null>(() => {
    const fx = fixtures.data.fixtures.find((f) => f.id === m.matchId);
    return m.tv ?? fx?.tv ?? null;
  }, [m.tv, m.matchId, fixtures.data.fixtures]);

  // Our full-time result, from the data already present: at an away fixture
  // Arsenal are score.away. Drives the FT scoreline's tint (win → gold-pale,
  // loss → desaturated white, draw → plain white) so the result reads on red.
  const ftResult = useMemo<'w' | 'd' | 'l' | null>(() => {
    if (m.phase !== 'ft' || !m.score) return null;
    const ours = m.venue === 'A' ? m.score.away : m.score.home;
    const theirs = m.venue === 'A' ? m.score.home : m.score.away;
    if (ours > theirs) return 'w';
    if (ours < theirs) return 'l';
    return 'd';
  }, [m.phase, m.score?.home, m.score?.away, m.venue]);

  return (
    <div className="screen now-screen">
      {/* ── HERO ── */}
      <section className={`hero hero--${m.phase}`} ref={heroRef}>
        <Floodlight phase={m.phase} />
        <span className="hero-ghost" aria-hidden="true">
          {m.opponentShort ?? ''}
        </span>
        <div className="hero-inner">
          <div className="hero-top">
            <span className="hero-phase">{PHASE_LABEL[m.phase]}</span>
            <span className="hero-top-right">
              <WatchChip tv={resolvedTv} />
              <StaleBadge />
            </span>
          </div>

          <div className="hero-tie">
            <span className="hero-team hero-team--ars">Arsenal</span>
            <span className="hero-vs">{m.venue === 'A' ? '@' : 'v'}</span>
            <span className="hero-team">{m.opponent}</span>
          </div>
          <div className="hero-meta">
            {m.comp && <span>{m.comp}</span>}
            <span>{fixtureTimeLabel({ kickoffUtc: m.kickoffUtc, timeTbc: m.timeTbc })}</span>
            <span>{venueLabel}</span>
          </div>

          <div className="hero-cta">
          {(m.phase === 'pre' || m.phase === 'idle') && (
            <>
              {m.timeTbc ? (
                <div className="countdown countdown--zero">Kick-off TBC</div>
              ) : (
                <CountdownBlock kickoffUtc={m.kickoffUtc} />
              )}
              {!m.timeTbc && (
                <div className="hero-actions">
                  <button className="ghost-btn" onClick={() => addToCalendar(heroFixture)}>
                    Add to calendar
                  </button>
                </div>
              )}
            </>
          )}

          {isLivePhase(m) && (
            <>
              {m.score ? (
                <ScoreLine
                  home={m.score.home}
                  away={m.score.away}
                  opponentShort={m.opponentShort ?? 'OPP'}
                  venue={m.venue}
                />
              ) : (
                <div className="score-pending">
                  <div className="score-line score-line--pending" aria-label="Score not yet available">
                    <span className="score-team">{m.venue === 'A' ? (m.opponentShort ?? 'OPP') : 'ARS'}</span>
                    <span className="score-nums">
                      <span className="score-pending-cell">–</span>
                      <span className="score-dash">–</span>
                      <span className="score-pending-cell">–</span>
                    </span>
                    <span className="score-team">{m.venue === 'A' ? 'ARS' : (m.opponentShort ?? 'OPP')}</span>
                  </div>
                  <span className="score-pending-sub">
                    {match.online ? 'Live score arriving…' : 'Live score unavailable offline'}
                  </span>
                </div>
              )}
              <div className="hero-minute">
                {m.phase === 'ht' ? 'HT' : m.minute !== null ? `${m.minute}′` : ''}
              </div>
              <div className="hero-actions">
                <button className="ghost-btn" onClick={onOpenTerrace}>
                  Join the North Bank
                </button>
              </div>
            </>
          )}

          {m.phase === 'ft' && m.score && (
            <div className={`ft-score ft-score--${ftResult ?? 'd'}`}>
              <ScoreLine
                home={m.score.home}
                away={m.score.away}
                opponentShort={m.opponentShort ?? 'OPP'}
                venue={m.venue}
              />
            </div>
          )}
          </div>
        </div>
      </section>

      {/* ── Pre-match: the crowd call — W/D/L tap also fires the mood gauge ── */}
      {(m.phase === 'pre' || m.phase === 'idle') && (
        <>
          <Rule label="Your call" accent="var(--red)" />
          <PredictionStrip matchId={m.matchId} />
        </>
      )}

      {/* ── Collective H2H read — match-context block, matchday (pre) only.
           Suppressed on idle to avoid competing with "From the archive".
           Self-suppresses when there are no real entries for this opponent. ── */}
      {m.phase === 'pre' && (
        <H2HReadBlock entries={lore.data.entries} opponent={m.opponent} />
      )}

      {/* ── Live: events ── */}
      {isLivePhase(m) && (
        <>
          <Rule label="Events" accent="var(--red)" />
          <EventsTimeline events={m.events} players={squad.data.players} onOpenPlayer={onOpenPlayer} />
        </>
      )}

      {/* ── Full-time: the Gauge ── */}
      {m.phase === 'ft' && (
        <>
          <Rule label="The gauge" accent="var(--red)" />
          <GaugePanel
            matchId={m.matchId}
            matchLabel={
              m.score ? `Arsenal ${m.score.home}–${m.score.away} ${m.opponent}` : `Arsenal v ${m.opponent}`
            }
          />
        </>
      )}

      {/* ── Today Lead Dispatch — the morning paper. Renders only off-match
           (idle/pre); during live/HT/FT the match state owns the screen. The
           feed layer merges the bundled dispatch over old-schema/null live
           payloads, so the old "Around the club" list cannot become the
           homepage again because a cached feed is behind. ── */}
      {(m.phase === 'idle' || m.phase === 'pre') && news.data.today && (
        <TodayDispatchBlock
          today={news.data.today}
          onOpenMatch={onOpenMatch}
          onOpenPlayer={onOpenPlayer}
          onOpenEntry={onOpenEntry}
        />
      )}

      {/* ── Idle: pinned champions memory. The old "Last time out" result strip
           fought the forward-looking Now surface; this keeps one enduring
           emotional anchor without making the homepage feel backwards. ── */}
      {m.phase === 'idle' && <ChampionsPinnedCard lastSeason={club.data.lastSeason} onOpenEntry={onOpenEntry} />}

      {/* ── From the archive — one embedded history doorway. "This day"
           and "From the archive" were two separate widgets pointing at the same
           place; folded into a single calm section under one rule. The dated
           "this day" entry leads (it's timely); a rotating Vault pick follows
           as a second way in when the two differ. ── */}
      {m.phase === 'idle' && (thisDay || (vaultPick && onOpenEntry)) && (
        <>
          <Rule label="From the archive" accent="var(--gold)" />
          {thisDay &&
            (thisDay.entryId && onOpenEntry ? (
              <button className="this-day this-day--link" onClick={() => onOpenEntry(thisDay.entryId!)}>
                <span className="this-day-year">{thisDay.year}</span>
                <p>{thisDay.text}</p>
                <span className="last-result-arrow">→</span>
              </button>
            ) : (
              <div className="this-day">
                <span className="this-day-year">{thisDay.year}</span>
                <p>{thisDay.text}</p>
              </div>
            ))}
          {vaultPick && onOpenEntry && vaultPick.id !== thisDay?.entryId && (
            <button className="archive-onramp" onClick={() => onOpenEntry(vaultPick.id)}>
              <span className="archive-onramp-body">
                <span className="archive-onramp-title">{vaultPick.title}</span>
                {vaultPick.subtitle && <span className="archive-onramp-sub">{vaultPick.subtitle}</span>}
              </span>
              <span className="last-result-arrow">→</span>
            </button>
          )}
        </>
      )}
    </div>
  );
};
