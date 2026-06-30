/**
 * Matches — the season, dynamic and feed-fed. Month nav over the full
 * fixture list; each fixture opens a detail page with kickoff facts, H2H
 * history, and (for played matches) the result and that match's Gauge.
 */
import { useMemo, useState } from 'react';
import { DetailHeader, EmptyNote, Rule, StaleBadge } from '../components/chrome';
import { GaugePanel } from '../components/Gauge';
import { PredictionStrip } from '../components/PredictionStrip';
import { ShareButton } from '../components/ShareButton';
import { WatchChip } from '../components/WatchChip';
import { H2HFeel } from '../components/Lore';
import { FEEDS, useFeed } from '../lib/feeds';
import { resolveEntry } from '../lib/codex';
import { addToCalendar } from '../lib/ics';
import { compShort, competitionBadge, dayOfWeek, difficultyFromH2H, fixtureDateParts, fixtureTimeLabel, monthOf } from '../lib/matchday';
import { matchLink } from '../lib/share';
import type { ClubFeed, Difficulty, Fixture, FixturesFeed, H2HRecord, LoreEntry, ResultLetter } from '../lib/types';

const DIFF_LABEL: Record<Difficulty, string> = { hard: 'Tough', mid: 'Even', winnable: 'Winnable' };
const RES_CLASS: Record<ResultLetter, string> = { W: 'res-w', D: 'res-d', L: 'res-l' };

/** A row of small W/D/L marks — newest last, matching the squad form-strip read. */
const FormMarks = ({ form }: { form: ResultLetter[] }) => (
  <span className="form-marks" aria-label={`Recent form: ${form.join(', ')}`}>
    {form.map((r, i) => (
      <i key={i} className={`form-mark ${RES_CLASS[r]}`}>
        {r}
      </i>
    ))}
  </span>
);

function resultLetter(f: Fixture): ResultLetter | null {
  if (f.status !== 'ft' || !f.score) return null;
  if (f.score.home > f.score.away) return 'W';
  if (f.score.home < f.score.away) return 'L';
  return 'D';
}

// ── Detail ───────────────────────────────────────────────────────────────────
const MatchDetail = ({
  fixture,
  h2h,
  connectedEntryTitle,
  loreEntries,
  arsenalForm,
  onBack,
  backLabel,
  trail,
  onOpenThread,
  onOpenEntry,
}: {
  fixture: Fixture;
  h2h: H2HRecord | null;
  /**
   * The verified codex entry's title when this fixture's H2H carries a real,
   * resolved tie — drives the connected-history chip's honest label. Null when
   * there is no genuine link (most opponents) or the id doesn't resolve.
   */
  connectedEntryTitle: string | null;
  /** The loaded lore feed — folded into the emotional H2H for this opponent. */
  loreEntries: LoreEntry[];
  /** Arsenal's recent run (newest last), reused from the club feed. */
  arsenalForm: ResultLetter[];
  onBack: () => void;
  /** Names where Back returns to (the layer/tab beneath this one). */
  backLabel?: string;
  /** The full ancestor path for the "where am I" breadcrumb. */
  trail?: string[];
  onOpenThread: (matchId: string) => void;
  onOpenEntry: (id: string) => void;
}) => {
  const letter = resultLetter(fixture);
  const played = letter !== null;
  const oppForm = fixture.opponentForm ?? [];
  const showForm = !played && (arsenalForm.length > 0 || oppForm.length > 0);
  const wPct = h2h
    ? Math.round((h2h.record.w / Math.max(1, h2h.record.w + h2h.record.d + h2h.record.l)) * 100)
    : 0;

  return (
    <div className="screen detail-screen">
      <DetailHeader
        onBack={onBack}
        backLabel={backLabel ?? 'Matches'}
        trail={trail}
        right={
          <ShareButton
            ghost
            label="Share"
            moment={{
              title: 'The Cannon — match',
              text: played
                ? `Arsenal ${fixture.score!.home}–${fixture.score!.away} ${fixture.opponent} (${fixture.comp}).`
                : `Arsenal ${fixture.venue === 'A' ? 'away at' : 'vs'} ${fixture.opponent} — ${fixtureTimeLabel(fixture)}.`,
              url: matchLink(fixture.id),
            }}
          />
        }
      />

      <section
        className={`detail-hero${played ? ` detail-hero--${RES_CLASS[letter!]}` : ' detail-hero--upcoming'}`}
      >
        {!played && (
          <span className="hero-ghost" aria-hidden="true">
            {fixture.opponentShort}
          </span>
        )}
        <div className="detail-hero-inner">
          <div className="detail-hero-top">
            <span className="detail-comp">{fixture.comp}</span>
            <WatchChip tv={fixture.tv} />
          </div>
          <h2 className="detail-tie">
            Arsenal <em>{fixture.venue === 'A' ? '@' : 'v'}</em> {fixture.opponent}
          </h2>
          <div className="detail-facts">
            <span>{fixture.ground ?? (fixture.venue === 'H' ? 'Emirates Stadium' : 'Away')}</span>
            {fixture.status === 'postponed' && <span className="detail-postponed">Postponed</span>}
          </div>
          <div className="hero-cta">
            {played ? (
              <div className="detail-score">
                {fixture.score!.home}
                <span>–</span>
                {fixture.score!.away}
              </div>
            ) : (
              <div className="detail-when">{fixtureTimeLabel(fixture)}</div>
            )}
            {!played && fixture.status !== 'postponed' && (
              <div className="hero-actions">
                {!fixture.timeTbc && (
                  <button className="ghost-btn" onClick={() => addToCalendar(fixture)}>
                    Add to calendar
                  </button>
                )}
                <button className="ghost-btn" onClick={() => onOpenThread(fixture.id)}>
                  Match thread
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {!played && fixture.status !== 'postponed' && (
        <>
          <Rule label="Your call" accent="var(--gold)" />
          <PredictionStrip matchId={fixture.id} />
        </>
      )}

      {showForm && (
        <>
          <Rule label="Form going in" />
          <div className="form-going-in">
            {arsenalForm.length > 0 && (
              <div className="form-going-row">
                <span className="form-going-team">Arsenal</span>
                <FormMarks form={arsenalForm} />
              </div>
            )}
            {oppForm.length > 0 && (
              <div className="form-going-row">
                <span className="form-going-team">{fixture.opponent}</span>
                <FormMarks form={oppForm} />
              </div>
            )}
          </div>
        </>
      )}

      {h2h && (
        <>
          <Rule label="Head to head" accent="var(--gold)" />
          <div className="h2h">
            <div className="h2h-record">
              <div className="h2h-cell h2h-cell--w">
                <strong>{h2h.record.w}</strong>
                <em>Arsenal wins</em>
              </div>
              <div className="h2h-cell">
                <strong>{h2h.record.d}</strong>
                <em>Draws</em>
              </div>
              <div className="h2h-cell">
                <strong>{h2h.record.l}</strong>
                <em>{fixture.opponent} wins</em>
              </div>
            </div>
            <div className="h2h-bar">
              <div className="h2h-bar-fill" style={{ width: `${wPct}%` }} />
            </div>
          </div>

          <Rule label="Last five meetings" />
          <ul className="meetings">
            {h2h.recent.map((mt, i) => (
              <li key={i} className="meeting">
                <span className={`meeting-res ${RES_CLASS[mt.r]}`}>{mt.r}</span>
                <span className="meeting-score">{mt.score}</span>
                <span className="meeting-where">{mt.home ? 'Arsenal (H)' : `${fixture.opponent} (A)`}</span>
                <span className="meeting-date">{mt.date}</span>
              </li>
            ))}
          </ul>

          <Rule label="The read" accent="var(--gold)" />
          <blockquote className="oracle">
            <p>“{h2h.insight}”</p>
          </blockquote>

          {/* A single connected-history chip, shown ONLY when this opponent's
              H2H carries a genuine, verified codex tie that resolves. Reuses the
              unified gold honour-chip link affordance used across the app. */}
          {h2h.entryId && connectedEntryTitle && (
            <div className="connected-rail connected-rail--history">
              <button
                className="honour-chip honour-chip--link"
                onClick={() => onOpenEntry(h2h.entryId!)}
              >
                From the archive: {connectedEntryTitle} <span aria-hidden="true">→</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* The proprietary emotional H2H — what no stats feed can give: how the
          North Bank feels about, and calls, this opponent. Honest empty state
          until we've actually played them in-app. */}
      <H2HFeel entries={loreEntries} opponent={fixture.opponent} />

      {played && (
        <>
          <Rule label="The gauge" accent="var(--red)" />
          <GaugePanel
            matchId={fixture.id}
            matchLabel={`Arsenal ${fixture.score!.home}–${fixture.score!.away} ${fixture.opponent}`}
          />
        </>
      )}
    </div>
  );
};

// ── Row ──────────────────────────────────────────────────────────────────────
const FixtureRow = ({
  fixture,
  onOpen,
  next,
  difficulty,
}: {
  fixture: Fixture;
  onOpen: (f: Fixture) => void;
  next?: boolean;
  difficulty: Difficulty;
}) => {
  const { day, mon } = fixtureDateParts(fixture);
  const dow = dayOfWeek(fixture.kickoffUtc);
  const letter = resultLetter(fixture);
  const cb = competitionBadge(fixture.comp);

  return (
    <button className={`fixture-row${next ? ' fixture-row--next' : ''}`} onClick={() => onOpen(fixture)}>
      {next && <span className="fixture-next-tag">Next</span>}
      <span className="fixture-date">
        {dow && <small className="fixture-dow">{dow}</small>}
        <strong>{day}</strong>
        <em>{mon}</em>
      </span>
      <span className="fixture-main">
        <span className="fixture-opp">
          {fixture.opponent}
          {fixture.status === 'postponed' && <i className="fixture-pp">PP</i>}
        </span>
        <span className="fixture-sub">
          <span
            className={`comp-badge comp-badge--${cb.kind}`}
            data-unavailable={!cb.available ? 'true' : undefined}
            title={cb.available ? undefined : 'Not available yet'}
          >
            {cb.short}{!cb.available ? ' · soon' : ''}
          </span>
          {' · '}{fixture.venue}
          {fixture.tv ? ` · ${fixture.tv}` : ''}
        </span>
      </span>
      {letter ? (
        <span className={`fixture-result ${RES_CLASS[letter]}`}>
          {fixture.score!.home}–{fixture.score!.away}
        </span>
      ) : fixture.status === 'live' ? (
        <span className="fixture-live">
          <span className="live-dot pulse" /> Live
        </span>
      ) : (
        <span className={`fixture-diff fixture-diff--${difficulty}`}>{DIFF_LABEL[difficulty]}</span>
      )}
    </button>
  );
};

// ── Screen ───────────────────────────────────────────────────────────────────
export const MatchesScreen = ({
  openMatchId,
  onOpenMatch,
  onCloseMatch,
  onOpenThread,
  onOpenEntry,
  backLabel,
  trail,
}: {
  openMatchId: string | null;
  onOpenMatch: (matchId: string) => void;
  onCloseMatch: () => void;
  onOpenThread: (matchId: string) => void;
  onOpenEntry: (id: string) => void;
  backLabel?: string;
  trail?: string[];
}) => {
  const feed = useFeed(FEEDS.fixtures);
  const data: FixturesFeed = feed.data;
  const club = useFeed(FEEDS.club);
  const lore = useFeed(FEEDS.lore);
  const codex = useFeed(FEEDS.codex);
  const squad = useFeed(FEEDS.squad);
  const [month, setMonth] = useState('All');

  // Arsenal's recent run (newest last) from the club feed's all-comps run-in,
  // which is stored most-recent-first. Guard the legacy string[] shape.
  const arsenalForm = useMemo<ResultLetter[]>(() => {
    const last10 = (club.data as ClubFeed).lastSeason?.last10 ?? [];
    return last10
      .filter((g): g is { r: ResultLetter; comp: string; opp: string; home: boolean } =>
        !!g && typeof g === 'object' && 'r' in g,
      )
      .slice(0, 5)
      .map((g) => g.r)
      .reverse();
  }, [club.data]);

  // Month chips, derived from kickoff dates. With no fixtures at all there is
  // nothing to filter — suppress the lone "All" chip so it doesn't read as a
  // broken control above an empty list.
  const months = useMemo(() => {
    const seen: string[] = [];
    for (const f of data.fixtures) {
      const mo = monthOf(f.kickoffUtc);
      if (mo && !seen.includes(mo)) seen.push(mo);
    }
    return seen.length === 0 ? [] : ['All', ...seen];
  }, [data.fixtures]);

  const open = openMatchId ? data.fixtures.find((f) => f.id === openMatchId) ?? null : null;
  if (open) {
    const h2h = data.h2h?.[open.opponent] ?? null;
    // Resolve the connected codex tie's title for an honest chip label. Only a
    // real, resolving entry yields a title — an unknown id renders nothing.
    const resolved = h2h?.entryId ? resolveEntry(h2h.entryId, codex.data, squad.data) : null;
    const connectedEntryTitle = resolved?.kind === 'codex' ? resolved.entry.title : null;
    return (
      <MatchDetail
        fixture={open}
        h2h={h2h}
        connectedEntryTitle={connectedEntryTitle}
        loreEntries={lore.data.entries}
        arsenalForm={arsenalForm}
        onBack={onCloseMatch}
        backLabel={backLabel}
        trail={trail}
        onOpenThread={onOpenThread}
        onOpenEntry={onOpenEntry}
      />
    );
  }

  const noFixtures = data.fixtures.length === 0;
  const filtered =
    month === 'All' ? data.fixtures : data.fixtures.filter((f) => monthOf(f.kickoffUtc) === month);
  const nextId =
    data.fixtures
      .filter((f) => f.status === 'scheduled' && Date.parse(f.kickoffUtc) > Date.now())
      .sort((a, b) => Date.parse(a.kickoffUtc) - Date.parse(b.kickoffUtc))[0]?.id ?? null;

  return (
    <div className="screen matches-screen">
      <div className="screen-head">
        <div>
          <h1 className="screen-title">Matches</h1>
          <p className="screen-sub">The {data.season} season, match by match</p>
        </div>
        <div className="screen-head-right">
          <span className="season-chip">{data.season}</span>
          <StaleBadge />
        </div>
      </div>

      <div className="chip-strip" role="tablist" aria-label="Filter by month">
        {months.map((mo) => (
          <button
            key={mo}
            className={`chip${month === mo ? ' active' : ''}`}
            onClick={() => setMonth(mo)}
            role="tab"
            aria-selected={month === mo}
          >
            {mo}
          </button>
        ))}
      </div>

      {data.provisional && (
        <p className="empty-note provisional-note">
          Released league dates shown here — kick-off times, TV and cups can still move.
        </p>
      )}

      <div className="fixture-list">
        {filtered.map((f) => (
          <FixtureRow
            key={f.id}
            fixture={f}
            onOpen={(fx) => onOpenMatch(fx.id)}
            next={f.id === nextId}
            difficulty={difficultyFromH2H(data.h2h?.[f.opponent]) ?? f.difficulty ?? 'mid'}
          />
        ))}
        {filtered.length === 0 &&
          (noFixtures ? (
            <EmptyNote>The fixture list lands when the season's confirmed.</EmptyNote>
          ) : (
            <EmptyNote>No fixtures in {month} yet.</EmptyNote>
          ))}
      </div>
    </div>
  );
};
