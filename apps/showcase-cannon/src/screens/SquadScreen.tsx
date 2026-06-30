/**
 * Squad — the players as they are this week: availability, form, stats —
 * plus the Club section (title season, scorers, trophy timeline) folded in
 * as a sub-view rather than burning a whole tab on history.
 */
import { useEffect, useState } from 'react';
import { DetailHeader, EmptyNote, Rule, StaleBadge, YearTag } from '../components/chrome';
import { ShareButton } from '../components/ShareButton';
import { LoreRow } from '../components/Lore';
import { GlossaryBlock } from '../components/Glossary';
import { fetchTakes } from '../lib/api';
import { FEEDS, useFeed } from '../lib/feeds';
import { honourEntryId } from '../lib/codex';
import { playerLink } from '../lib/share';
import { championsMemoryFromClub } from '../lib/verifiedChampions';
import type { Availability, ClubFeed, CodexEntry, CodexFeed, GlossaryFeed, LoreFeed, Player, Take } from '../lib/types';

const AVAIL: Record<Availability, { label: string; cls: string }> = {
  fit: { label: 'Fit', cls: 'avail--fit' },
  doubt: { label: 'Doubt', cls: 'avail--doubt' },
  injured: { label: 'Injured', cls: 'avail--injured' },
  suspended: { label: 'Suspended', cls: 'avail--suspended' },
};

// ── Player profile — an editorial spread, not a card. Type carries it; no
//    no gamification. The number is a quiet watermark, the name leads.
const PlayerHeader = ({ player }: { player: Player }) => (
  <header className="player-head">
    <span className="player-head-num" aria-hidden="true">
      {player.num}
    </span>
    {player.story?.terraceName && <span className="player-kicker">“{player.story.terraceName}”</span>}
    <h2 className="player-title">{player.full}</h2>
    <p className="player-line">
      <span>{player.pos}</span>
      <span aria-hidden="true">·</span>
      <span>No. {player.num}</span>
      <span aria-hidden="true">·</span>
      <span>{player.nat}</span>
      <span className={`avail avail--inline ${AVAIL[player.availability].cls}`}>
        {AVAIL[player.availability].label}
      </span>
    </p>
  </header>
);

/** A recent arrival with no verified Arsenal stat line yet shows a calm
 *  "new to Arsenal" line in place of fabricated figures — never a "0 goals". */
const ArrivalLine = ({ arrival }: { arrival: NonNullable<Player['arrival']> }) => (
  <p className="player-loan-note">
    {arrival.loan
      ? `On loan from ${arrival.from}`
      : /academy|hale end/i.test(arrival.from)
        ? `${arrival.from === 'Hale End' ? 'Hale End' : 'Academy'} pathway`
      : `New to Arsenal — from ${arrival.from}${arrival.year && arrival.year !== '—' ? `, ${arrival.year}` : ''}`}
  </p>
);

const playerKey = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function verifiedLeagueGoals(club: ClubFeed, player: Player): number | null {
  const scorer = club.lastSeason?.scorers.goals.find((s) => playerKey(s.n) === playerKey(player.name));
  return scorer?.v ?? null;
}

/** A compact verified line sourced from the club scorer table. If the central
 *  table has no figure for this player, the profile stays editorial. */
const SeasonLine = ({ player, club }: { player: Player; club: ClubFeed }) => {
  const goals = verifiedLeagueGoals(club, player);
  if (player.arrival) {
    return (
      <>
        <ArrivalLine arrival={player.arrival} />
        {goals !== null && (
          <div className="season-figures season-figures--verified">
            <div>
              <strong>{goals}</strong>
              <em>League goals</em>
            </div>
          </div>
        )}
      </>
    );
  }
  if (goals === null) return null;
  return (
    <div className="season-figures season-figures--verified">
      <div>
        <strong>{goals}</strong>
        <em>League goals</em>
      </div>
    </div>
  );
};

// ── Player detail — the programme profile: fact meets the terrace ───────────

/** Takes that mention this player — the fans' running commentary on him. */
const TerraceVerdict = ({ player, onOpenTerrace }: { player: Player; onOpenTerrace?: () => void }) => {
  const [mentions, setMentions] = useState<Take[]>([]);
  useEffect(() => {
    let live = true;
    fetchTakes().then(({ takes }) => {
      if (!live) return;
      const needles = [player.name, player.full, player.story?.terraceName]
        .filter((n): n is string => Boolean(n))
        .map((n) => n.toLowerCase());
      setMentions(
        takes
          .filter((t) => {
            const text = t.text.toLowerCase();
            return needles.some((n) => text.includes(n));
          })
          .sort((a, b) => b.up - a.up)
          .slice(0, 2),
      );
    });
    return () => {
      live = false;
    };
  }, [player.id]);

  if (mentions.length === 0) return null;
  return (
    <>
      <Rule label="The North Bank says" accent="#EF0107" />
      <ul className="verdicts">
        {mentions.map((t) => (
          <li key={t.id} className="verdict">
            <p>“{t.text}”</p>
            <footer>
              <span className="verdict-handle">{t.handle}</span>
              <span className="verdict-votes">▲ {t.up.toLocaleString()}</span>
            </footer>
          </li>
        ))}
      </ul>
      {onOpenTerrace && (
        <div className="verdict-cta">
          <button className="ghost-btn" onClick={onOpenTerrace}>
            Add yours on the North Bank
          </button>
        </div>
      )}
    </>
  );
};

const PlayerDetail = ({
  player,
  onBack,
  backLabel,
  trail,
  onOpenTerrace,
  codex,
  club,
  onOpenEntry,
  onOpenYear,
}: {
  player: Player;
  onBack: () => void;
  /** Names where Back returns to (the layer/tab beneath this one). */
  backLabel?: string;
  /** The full ancestor path for the "where am I" breadcrumb. */
  trail?: string[];
  onOpenTerrace?: () => void;
  codex: CodexFeed;
  club: ClubFeed;
  onOpenEntry?: (id: string) => void;
  onOpenYear?: (year: string) => void;
}) => {
  const story = player.story;
  // A recent arrival has no verified stat line — the share line says where he
  // came from rather than presenting a fabricated stat.
  const goals = verifiedLeagueGoals(club, player);
  const arrivalShare =
    player.arrival
      ? player.arrival.loan
        ? `on loan from ${player.arrival.from}`
        : `new to Arsenal — from ${player.arrival.from}${player.arrival.year && player.arrival.year !== '—' ? `, ${player.arrival.year}` : ''}`
      : null;
  const shareText = arrivalShare
    ? `${player.full} (#${player.num}) — ${arrivalShare}. ${story?.lede ?? player.note ?? ''}`.trim()
      : goals !== null
        ? `${player.full} (#${player.num}) — ${goals} league goals in the checked title table. ${story?.lede ?? player.note ?? ''}`.trim()
        : `${player.full} (#${player.num}). ${story?.lede ?? player.note ?? ''}`.trim();
  return (
    <div className="screen detail-screen player-screen">
      <DetailHeader
        onBack={onBack}
        backLabel={backLabel ?? 'Club'}
        trail={trail}
        right={
          <ShareButton
            ghost
            label="Share"
            moment={{
              title: `The Cannon — ${player.full}`,
              text: shareText,
              url: playerLink(player.id),
            }}
          />
        }
      />

      <PlayerHeader player={player} />
      {player.availabilityNote && <p className="player-avail-note">{player.availabilityNote}</p>}
      {story && <p className="player-lede">{story.lede}</p>}

      <SeasonLine player={player} club={club} />

      {/* The story — the wiki-style history, read as one uninterrupted block. */}
      {story ? (
        <>
          {story.chapters.map((ch) => (
            <article key={ch.title} className="story-chapter">
              <Rule label={ch.title} accent="var(--gold)" />
              <p className="story-text">{ch.text}</p>
            </article>
          ))}

          {story.timeline.length > 0 && (
            <>
              <Rule label="Timeline" />
              <ol className="story-timeline">
                {story.timeline.map((t, i) => (
                  <li key={`${t.year}-${i}`}>
                    <YearTag year={t.year} onOpenYear={onOpenYear} />
                    <span className="story-event">{t.event}</span>
                  </li>
                ))}
              </ol>
            </>
          )}

          <div className="fact-file">
            <div>
              <em>Born</em>
              <strong>{story.factFile.born}</strong>
            </div>
            <div>
              <em>Signed</em>
              <strong>{story.factFile.signed}</strong>
            </div>
            {story.honours.length > 0 && (
              <div className="fact-honours">
                <em>Honours</em>
                <div className="honour-chips">
                  {story.honours.map((h) => {
                    const entryId = honourEntryId(h, codex);
                    return entryId && onOpenEntry ? (
                      <button key={h} className="honour-chip honour-chip--link" onClick={() => onOpenEntry(entryId)}>
                        {h} <span aria-hidden="true">→</span>
                      </button>
                    ) : (
                      <span key={h} className="honour-chip">
                        {h}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <a
            className="wiki-link"
            href={`https://en.wikipedia.org/wiki/Special:Search/${encodeURIComponent(player.full)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Read more on Wikipedia →
          </a>
        </>
      ) : (
        player.note && (
          <>
            <Rule label="The book on him" accent="var(--gold)" />
            <blockquote className="oracle">
              <p>{player.note}</p>
            </blockquote>
          </>
        )
      )}

      {/* The fans' verdict — community last, facts first. */}
      <TerraceVerdict player={player} onOpenTerrace={onOpenTerrace} />
    </div>
  );
};

// ── Club sub-view ────────────────────────────────────────────────────────────
const VAULT_GROUPS: Array<{ kind: CodexEntry['kind']; label: string }> = [
  { kind: 'trophy', label: 'Trophies' },
  { kind: 'season', label: 'Seasons' },
  { kind: 'legend', label: 'Legends' },
];

const ClubView = ({
  club,
  codex,
  lore,
  glossary,
  onOpenEntry,
  onOpenLore,
}: {
  club: ClubFeed;
  codex: CodexFeed;
  lore: LoreFeed;
  glossary: GlossaryFeed;
  onOpenEntry?: (id: string) => void;
  onOpenLore?: (matchId: string) => void;
}) => {
  const [q, setQ] = useState('');
  const champions = championsMemoryFromClub(club.lastSeason);

  const query = q.trim().toLowerCase();
  const matches = (e: CodexEntry) =>
    !query ||
    e.title.toLowerCase().includes(query) ||
    (e.subtitle ?? '').toLowerCase().includes(query) ||
    e.tags.some((t) => t.toLowerCase().includes(query));
  // The lore Matches index — newest first, honouring the Vault search box so a
  // "Spurs" query narrows the book too. Illustrative samples sort in but stay
  // visibly badged.
  const loreMatches = [...lore.entries]
    .filter(
      (e) =>
        !query ||
        e.opponent.toLowerCase().includes(query) ||
        e.comp.toLowerCase().includes(query) ||
        e.summary.toLowerCase().includes(query),
    )
    .sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt));
  return (
    <div className="club-view">
      {champions && (
        <section className="champions-card">
          <span className="champions-label">{champions.label}</span>
          <h2 className="champions-headline">{champions.title}</h2>
          <p className="champions-fan-note">{champions.note}</p>
          <div className="champions-stats">
            {champions.stats.map((s) => (
              <span key={s.l}>
                <strong>{s.v}</strong>
                <em>{s.l}</em>
              </span>
            ))}
          </div>
          <p className="champions-scorers">
            League goals: {champions.scorers.map((p) => `${p.n} ${p.v}`).join(' · ')}
          </p>
          <p className="champions-fan-detail">{champions.detail}</p>
          {onOpenEntry && (
            <button className="champions-more" onClick={() => onOpenEntry(champions.entryId)}>
              The title season →
            </button>
          )}
        </section>
      )}

      {/* Club archive — the searchable history layer. Trophies live here only;
          no duplicate timeline. Each group carries its count so the shape of
          the archive is legible at a glance; a search that matches nothing
          gets an honest empty state rather than a silent gap. */}
      {onOpenEntry && codex.entries.length > 0 && (
        <>
          <Rule
            label="Club archive"
            accent="#EF0107"
            right={
              <span className="vault-count">
                {codex.entries.length} entr{codex.entries.length === 1 ? 'y' : 'ies'}
              </span>
            }
          />
          <input
            className="moment-input vault-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search the archive — Henry, Invincibles, 2004…"
            aria-label="Search the club archive"
          />
          {(() => {
            const groups = VAULT_GROUPS.map(({ kind, label }) => ({
              kind,
              label,
              items: codex.entries.filter((e) => e.kind === kind && matches(e)),
            })).filter((g) => g.items.length > 0);
            if (groups.length === 0) {
              return <EmptyNote>Nothing in the club archive matches “{q.trim()}”.</EmptyNote>;
            }
            return groups.map(({ kind, label, items }) => (
              <div key={kind} className="vault-group">
                <span className="vault-group-label">
                  {label} <span className="vault-group-count">{items.length}</span>
                </span>
                {items.map((e) => (
                  <button key={e.id} className="vault-row" onClick={() => onOpenEntry(e.id)}>
                    <span className="vault-row-title">{e.title}</span>
                    {e.subtitle && <span className="vault-row-sub">{e.subtitle}</span>}
                  </button>
                ))}
              </div>
            ));
          })()}
        </>
      )}

      {/* Matches — every match put in the book at full-time, newest first. */}
      {onOpenLore && (
        <div className="vault-group">
          <Rule label="Matches" accent="#EF0107" />
          {loreMatches.length > 0 ? (
            loreMatches.map((e) => <LoreRow key={e.matchId} entry={e} onOpen={onOpenLore} />)
          ) : (
            <EmptyNote>The first match goes in the book after kickoff.</EmptyNote>
          )}
        </div>
      )}

      {/* Learn the club — plain UK-English words and chants for newcomers. */}
      <GlossaryBlock glossary={glossary} />
    </div>
  );
};

// ── Screen ───────────────────────────────────────────────────────────────────
export const SquadScreen = ({
  openPlayerId,
  onOpenPlayer,
  onClosePlayer,
  onOpenTerrace,
  onOpenEntry,
  onOpenLore,
  onOpenYear,
  startInClub,
  backLabel,
  trail,
}: {
  openPlayerId: string | null;
  onOpenPlayer: (id: string) => void;
  onClosePlayer: () => void;
  onOpenTerrace?: () => void;
  onOpenEntry?: (id: string) => void;
  onOpenLore?: (matchId: string) => void;
  onOpenYear?: (year: string) => void;
  /** Open straight on the Club sub-view (e.g. arriving from a lore deep link). */
  startInClub?: boolean;
  backLabel?: string;
  trail?: string[];
}) => {
  const squad = useFeed(FEEDS.squad);
  const club = useFeed(FEEDS.club);
  const codex = useFeed(FEEDS.codex);
  const lore = useFeed(FEEDS.lore);
  const glossary = useFeed(FEEDS.glossary);
  const [view, setView] = useState<'squad' | 'club'>(startInClub ? 'club' : 'squad');

  const open = openPlayerId ? squad.data.players.find((p) => p.id === openPlayerId) ?? null : null;
  if (open)
    return (
      <PlayerDetail
        player={open}
        onBack={onClosePlayer}
        backLabel={backLabel}
        trail={trail}
        onOpenTerrace={onOpenTerrace}
        codex={codex.data}
        club={club.data}
        onOpenEntry={onOpenEntry}
        onOpenYear={onOpenYear}
      />
    );

  const groups = [...new Set(squad.data.players.map((p) => p.group))];
  const unavailable = squad.data.players.filter((p) => p.availability !== 'fit');

  return (
    <div className="screen squad-screen">
      <div className="screen-head">
        <div>
          <h1 className="screen-title">{view === 'squad' ? 'Club' : 'The Club'}</h1>
          <p className="screen-sub">
            {view === 'squad' ? 'The champions, player by player' : 'A history written in gold'}
          </p>
        </div>
        <div className="screen-head-right">
          <span className="rule-toggle">
            {(['squad', 'club'] as const).map((v) => (
              <button key={v} className={`chip chip--small${view === v ? ' active' : ''}`} onClick={() => setView(v)}>
                {v === 'squad' ? 'Squad' : 'Club'}
              </button>
            ))}
          </span>
          <StaleBadge />
        </div>
      </div>

      {view === 'club' ? (
        <ClubView
          club={club.data}
          codex={codex.data}
          lore={lore.data}
          glossary={glossary.data}
          onOpenEntry={onOpenEntry}
          onOpenLore={onOpenLore}
        />
      ) : (
        <>
          {groups.map((g) => (
            <div key={g}>
              <Rule label={g} accent="var(--gold)" />
              <div className="player-grid">
                {squad.data.players
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <button key={p.id} className="player-card" onClick={() => onOpenPlayer(p.id)}>
                      <span className="player-card-num">{p.num}</span>
                      <span className="player-card-name">{p.name}</span>
                      <span className="player-card-sub">
                        {p.pos} · {p.nat}
                      </span>
                      {p.availability !== 'fit' && (
                        <span className={`avail avail--mini ${AVAIL[p.availability].cls}`}>
                          {AVAIL[p.availability].label}
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            </div>
          ))}
          {squad.data.players.length === 0 && <EmptyNote>Squad list arriving soon.</EmptyNote>}

          {/* Injuries are context, not the headline — the squad leads, this follows. */}
          {unavailable.length > 0 && (
            <>
              <Rule label="Treatment room" accent="#EF0107" />
              <ul className="treatment">
                {unavailable.map((p) => (
                  <li key={p.id} className="treatment-row">
                    <button onClick={() => onOpenPlayer(p.id)}>
                      <span className="treatment-name">{p.name}</span>
                      <span className={`avail ${AVAIL[p.availability].cls}`}>{AVAIL[p.availability].label}</span>
                      <span className="treatment-note">{p.availabilityNote}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
};
