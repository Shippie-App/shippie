/**
 * App shell. Four tabs — Now, Matches, Terrace, Squad — over the matchday
 * state machine. Deep links: ?m=<matchId> opens a match, ?p=<playerId> a
 * player, ?e=<entryId> a codex entry, ?tab=<id> a tab. Desktop is a
 * deliberate two-pane programme spread (content + Terrace rail).
 *
 * Codex navigation: a back-stack of entry IDs renders as an overlay above
 * the tabs. Resolving an ID routes a person to the live squad page and a
 * trophy/season/legend to an EntryPage; the stack lets you wander and return.
 */
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { OnboardingFlow } from '@shippie/showcase-kit-v2';
import { Masthead, TabBar, type TabId } from './components/chrome';
import { EntryPage } from './components/EntryPage';
import { LoreEntryPage } from './components/Lore';
import { YearView } from './components/YearView';
import { API_BASE } from './lib/api';
import { buildYearView, resolveEntry } from './lib/codex';
import { FEEDS, useFeed } from './lib/feeds';
import { armSafeEdges } from './lib/intents';
import { navReduce, type NavLayer } from './lib/navstack';
import type { CodexFeed, LoreFeed, SquadFeed, TodayDiscussionRoom } from './lib/types';
import { useEdgeSwipe } from './lib/useEdgeSwipe';
import { armOutbox } from './lib/outbox';
import { getHandle, isValidCustomHandle, normalizeHandle, storeHandle } from './lib/handle';
import { MatchesScreen } from './screens/MatchesScreen';
import { NowScreen } from './screens/NowScreen';
import { SquadScreen } from './screens/SquadScreen';
import { TerraceScreen } from './screens/TerraceScreen';

const TABS: TabId[] = ['now', 'matches', 'terrace', 'squad'];
const TAB_KEY = 'cannon_tab';
const ONBOARDING_VERSION = 1;

function initialState(): {
  tab: TabId;
  matchId: string | null;
  playerId: string | null;
  entryId: string | null;
  loreId: string | null;
} {
  const base = { matchId: null, playerId: null, entryId: null, loreId: null };
  try {
    const params = new URLSearchParams(window.location.search);
    const lore = params.get('lore');
    // A lore deep link lands in the Vault (Club sub-view) with the entry open.
    if (lore) return { tab: 'squad', ...base, loreId: lore };
    const e = params.get('e');
    if (e) return { tab: 'now', ...base, entryId: e };
    const m = params.get('m');
    const p = params.get('p');
    if (m) return { tab: 'matches', ...base, matchId: m };
    if (p) return { tab: 'squad', ...base, playerId: p };
    const t = params.get('tab') as TabId | null;
    if (t && TABS.includes(t)) return { tab: t, ...base };
    const saved = localStorage.getItem(TAB_KEY) as TabId | null;
    return { tab: saved && TABS.includes(saved) ? saved : 'now', ...base };
  } catch {
    return { tab: 'now', ...base };
  }
}

// The opening nav stack, derived from the deep-link result. At most one layer
// can be seeded (the deep link names a single surface); the order mirrors the
// precedence in initialState (lore → entry → match → player).
function seedLayers(initial: ReturnType<typeof initialState>): NavLayer[] {
  if (initial.loreId) return [{ kind: 'lore', id: initial.loreId }];
  if (initial.entryId) return [{ kind: 'entry', id: initial.entryId }];
  if (initial.matchId) return [{ kind: 'match', id: initial.matchId }];
  if (initial.playerId) return [{ kind: 'player', id: initial.playerId }];
  return [];
}

// Can we touch the History API at all? A sandboxed iframe without history
// access throws; compute the capability once so on-screen Back can fall back
// to a pure reducer pop instead of a broken history.back().
const canHistory = (() => {
  try {
    return typeof window !== 'undefined' && !!window.history;
  } catch {
    return false;
  }
})();

let outboxArmed = false;

/** Maps a nav layer to the short title used as the back-button label. */
function layerLabel(
  layer: NavLayer,
  codexData: CodexFeed,
  squadData: SquadFeed,
  loreData: LoreFeed,
): string {
  switch (layer.kind) {
    case 'year':
      return layer.id;
    case 'entry': {
      const r = resolveEntry(layer.id, codexData, squadData);
      return r?.kind === 'codex' ? r.entry.title : 'Entry';
    }
    case 'lore': {
      const e = loreData.entries.find((e) => e.matchId === layer.id);
      return e ? `v ${e.opponentShort}` : 'Match lore';
    }
    case 'match':
      return 'Matches';
    case 'player': {
      const r = resolveEntry(layer.id, codexData, squadData);
      return r?.kind === 'player' ? r.player.name : 'Player';
    }
  }
}

/** Maps a tab id to its short display label for the back button. */
function tabLabel(tab: string): string {
  switch (tab) {
    case 'now': return 'Now';
    case 'matches': return 'Matches';
    case 'terrace': return 'North Bank';
    case 'squad': return 'Club';
    default: return 'Back';
  }
}

/**
 * A codex/lore entry overlay surfaced above the tabs. It's a modal dialog:
 * labelled, Escape-closable, and it moves focus inside on open (onto the
 * overlay itself, which the screen's "← Back" button anchors) so keyboard and
 * screen-reader users land in the new surface rather than behind it.
 */
const EntryOverlay = ({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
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
  return (
    <div
      ref={ref}
      className="entry-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
    >
      {children}
    </div>
  );
};

const CannonOnboarding = () => {
  const initialHandle = useMemo(() => getHandle(), []);
  const [draft, setDraft] = useState(initialHandle);
  const normalized = normalizeHandle(draft);
  const valid = isValidCustomHandle(draft);

  return (
    <OnboardingFlow
      appSlug="cannon"
      version={ONBOARDING_VERSION}
      shippieFooter
      onComplete={() => {
        if (valid) storeHandle(normalized);
      }}
      slides={[
        {
          title: 'Welcome to The Cannon',
          cta: 'Enter North Bank',
          disabled: !valid,
          body: (
            <div className="cannon-onboarding">
              <p>
                Scores, fixtures, reports, the Arsenal codex, and a North Bank thread in one private matchday companion.
              </p>
              <label className="cannon-onboarding__field">
                <span>Your supporter name</span>
                <input
                  value={draft}
                  maxLength={20}
                  autoFocus
                  onChange={(event) => setDraft(event.currentTarget.value)}
                  placeholder="NorthBankNelson"
                />
              </label>
              <p className="cannon-onboarding__hint">
                Use 3-20 letters, numbers, spaces, dashes, or underscores. You can change it later in the Terrace.
              </p>
            </div>
          ),
        },
      ]}
    />
  );
};

export const App = () => {
  const initial = useMemo(initialState, []);
  useEffect(() => {
    if (!outboxArmed) {
      outboxArmed = true;
      armOutbox(API_BASE);
    }
    return armSafeEdges();
  }, []);
  const [activeTab, setActiveTab] = useState<TabId>(initial.tab);
  // One ordered stack of nav layers (match / player / entry / lore) over the
  // tab. Pushing opens; popping is the universal Back. The legacy single-value
  // fields below are derived from it so screen props and the URL sync survive.
  const [nav, dispatch] = useReducer(navReduce, undefined, () => ({ layers: seedLayers(initial) }));
  const [terraceThread, setTerraceThread] = useState<string | null>(null);
  // A North Bank room requested from Today's "Discuss" route. Selected on arrival
  // by TerraceScreen; cleared when the user taps a tab so direct nav is neutral.
  const [terraceRoom, setTerraceRoom] = useState<TodayDiscussionRoom | null>(null);

  const openMatchId = nav.layers.find((l) => l.kind === 'match')?.id ?? null;
  const openPlayerId = nav.layers.find((l) => l.kind === 'player')?.id ?? null;
  const entryStack = nav.layers.filter((l) => l.kind === 'entry').map((l) => l.id);
  const openLoreId = nav.layers.find((l) => l.kind === 'lore')?.id ?? null;
  // A year view is only ever the topmost layer (you open it from a timeline,
  // then pop back). Read it off the top so a deeper layer hides it.
  const top = nav.layers.at(-1);
  const openYearId = top?.kind === 'year' ? top.id : null;

  const match = useFeed(FEEDS.match);
  const codex = useFeed(FEEDS.codex);
  const squad = useFeed(FEEDS.squad);
  const lore = useFeed(FEEDS.lore);
  const loreEntry = openLoreId ? lore.data.entries.find((e) => e.matchId === openLoreId) ?? null : null;
  const liveNow = match.data.phase === 'live' || match.data.phase === 'ht';

  // The label shown on the back button of the topmost overlay — names where
  // you return to rather than a generic "Back" so every drill-down is legible.
  const penultimate = nav.layers.length >= 2 ? nav.layers[nav.layers.length - 2] : null;
  const computedBackLabel = penultimate
    ? layerLabel(penultimate, codex.data, squad.data, lore.data)
    : tabLabel(activeTab);

  // The full "where am I" trail: the active tab followed by every ancestor
  // layer below the current surface (we drop the top layer — that *is* the
  // surface you're looking at). DetailHeader only paints it when it's ≥2 deep.
  const crumbTrail = useMemo(
    () => [
      tabLabel(activeTab),
      ...nav.layers
        .slice(0, -1)
        .map((l) => layerLabel(l, codex.data, squad.data, lore.data)),
    ],
    [activeTab, nav.layers, codex.data, squad.data, lore.data],
  );

  const navigate = (tab: TabId) => {
    setActiveTab(tab);
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch {
      /* private mode */
    }
  };

  // The single, universal Back. When we have history access we route through
  // history.back() so our pushed entries stay in lockstep with the stack — the
  // popstate handler does the actual reducer pop. Sandboxed (no history): pop
  // directly. Every on-screen close control funnels through here.
  const goBack = () => {
    if (canHistory) window.history.back();
    else dispatch({ type: 'pop' });
  };

  // Open any codex ID. A person → the live squad page (replace the stack with
  // just that player); otherwise push an entry overlay. Unknown IDs are
  // ignored (the Vault is the safety net).
  const openEntry = (id: string) => {
    const resolved = resolveEntry(id, codex.data, squad.data);
    if (resolved?.kind === 'player') {
      dispatch({ type: 'reset', layers: [{ kind: 'player', id: resolved.player.id }] });
      navigate('squad');
      return;
    }
    if (resolved?.kind === 'codex') dispatch({ type: 'push', layer: { kind: 'entry', id: resolved.entry.id } });
  };
  const closeEntry = goBack;

  // Open a calendar year — any timeline year is a doorway into the year view
  // (the moments from that year across the club's history, folded on read).
  const openYear = (year: string) => dispatch({ type: 'push', layer: { kind: 'year', id: year } });
  const closeYear = goBack;
  const yearView = openYearId ? buildYearView(openYearId, codex.data) : null;

  const topEntryId = entryStack[entryStack.length - 1] ?? null;
  const topEntry = topEntryId ? resolveEntry(topEntryId, codex.data, squad.data) : null;

  // A detail/overlay carries its own contextual Share, so the masthead's
  // app-share hides — one Share per screen, sharing the most specific thing.
  const detailOpen =
    (activeTab === 'matches' && !!openMatchId) ||
    (activeTab === 'squad' && !!openPlayerId) ||
    !!topEntry ||
    openLoreId !== null ||
    openYearId !== null;

  // Keep ?m=/?p=/?e= shareable as the user browses (replaceState).
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      ['m', 'p', 'e', 'lore', 'tab'].forEach((k) => url.searchParams.delete(k));
      // A year view is a transient overlay we don't deep-link; leave the URL on
      // whatever the layer beneath it is so a back-pop lands somewhere shareable.
      if (openYearId) {
        if (loreEntry) url.searchParams.set('lore', loreEntry.matchId);
        else if (topEntry?.kind === 'codex') url.searchParams.set('e', topEntry.entry.id);
      } else if (loreEntry) url.searchParams.set('lore', loreEntry.matchId);
      else if (topEntry?.kind === 'codex') url.searchParams.set('e', topEntry.entry.id);
      else if (activeTab === 'matches' && openMatchId) url.searchParams.set('m', openMatchId);
      else if (activeTab === 'squad' && openPlayerId) url.searchParams.set('p', openPlayerId);
      window.history.replaceState(null, '', url.toString());
    } catch {
      /* sandboxed iframe without history access */
    }
  }, [activeTab, openMatchId, openPlayerId, topEntry, loreEntry, openYearId]);

  // History integration — the back-button fix. When the stack grows (a layer
  // opened) we push a real history entry so the system Back has something to
  // pop; on popstate we pop the reducer. The replaceState sync above keeps the
  // current entry's URL shareable; this coexists with it.
  const depth = nav.layers.length;
  const prevDepth = useRef(depth);
  useEffect(() => {
    if (depth > prevDepth.current && canHistory) {
      try {
        window.history.pushState({ cannonDepth: depth }, '');
      } catch {
        /* sandbox */
      }
    }
    prevDepth.current = depth;
  }, [depth]);

  const depthRef = useRef(depth);
  useEffect(() => {
    depthRef.current = depth;
  }, [depth]);
  useEffect(() => {
    const onPop = () => {
      if (depthRef.current > 0) dispatch({ type: 'pop' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Left-edge swipe-to-back on touch. Routes through goBack (same as on-screen
  // back) so history entries stay in lockstep with the nav stack.
  useEdgeSwipe(goBack, depth > 0);

  const openMatch = (matchId: string) => {
    dispatch({ type: 'push', layer: { kind: 'match', id: matchId } });
    navigate('matches');
  };

  const openThread = (matchId: string) => {
    setTerraceThread(matchId);
    setTerraceRoom(null);
    navigate('terrace');
  };

  const openPlayer = (playerId: string) => {
    dispatch({ type: 'push', layer: { kind: 'player', id: playerId } });
    navigate('squad');
  };

  // Open a match-lore entry as an overlay (the same chrome as a codex entry).
  const openLore = (matchId: string) => dispatch({ type: 'push', layer: { kind: 'lore', id: matchId } });
  const closeLore = goBack;

  const mainScreen = (() => {
    switch (activeTab) {
      case 'matches':
        return (
          <MatchesScreen
            openMatchId={openMatchId}
            onOpenMatch={(id) => dispatch({ type: 'push', layer: { kind: 'match', id } })}
            onCloseMatch={goBack}
            onOpenThread={openThread}
            onOpenEntry={openEntry}
            backLabel={computedBackLabel}
            trail={crumbTrail}
          />
        );
      case 'squad':
        return (
          <SquadScreen
            openPlayerId={openPlayerId}
            onOpenPlayer={(id) => dispatch({ type: 'push', layer: { kind: 'player', id } })}
            onClosePlayer={goBack}
            onOpenTerrace={() => navigate('terrace')}
            onOpenEntry={openEntry}
            onOpenLore={openLore}
            onOpenYear={openYear}
            startInClub={initial.loreId !== null}
            backLabel={computedBackLabel}
            trail={crumbTrail}
          />
        );
      case 'terrace':
        return (
          <TerraceScreen
            threadMatchId={terraceThread}
            selectedRoom={terraceRoom}
            onOpenEntry={openEntry}
            onOpenLore={openLore}
          />
        );
      default:
        return (
          <NowScreen
            onOpenMatch={openMatch}
            onOpenTerrace={() => navigate('terrace')}
            onOpenPlayer={openPlayer}
            onOpenEntry={openEntry}
          />
        );
    }
  })();

  return (
    <div className={`app-frame${liveNow ? ' app-frame--live' : ''}`}>
      <CannonOnboarding />
      <Masthead live={liveNow} share={!detailOpen} />
      <div className="app-body">
        {/* Key on the open detail id too: opening/closing a player or match
            detail remounts the pane so it starts at the top (and replays the
            entry animation) instead of inheriting the list's scroll. */}
        <main className="app-main" key={`${activeTab}:${openMatchId ?? ''}:${openPlayerId ?? ''}`}>
          {mainScreen}
        </main>
        {activeTab !== 'terrace' && (
          <aside className="terrace-rail" aria-label="North Bank">
            <TerraceScreen
              threadMatchId={terraceThread}
              selectedRoom={terraceRoom}
              onOpenEntry={openEntry}
              onOpenLore={openLore}
            />
          </aside>
        )}
      </div>
      {topEntry?.kind === 'codex' && !loreEntry && !yearView && (
        <EntryOverlay key={topEntry.entry.id} label={topEntry.entry.title} onClose={closeEntry}>
          <EntryPage entry={topEntry.entry} onOpen={openEntry} onBack={closeEntry} onOpenYear={openYear} backLabel={computedBackLabel} trail={crumbTrail} />
        </EntryOverlay>
      )}
      {loreEntry && !yearView && (
        <EntryOverlay
          key={loreEntry.matchId}
          label={`Arsenal ${loreEntry.result.score.home}–${loreEntry.result.score.away} ${loreEntry.opponent}`}
          onClose={closeLore}
        >
          <LoreEntryPage entry={loreEntry} onBack={closeLore} backLabel={computedBackLabel} trail={crumbTrail} />
        </EntryOverlay>
      )}
      {yearView && (
        <EntryOverlay key={`year:${yearView.year}`} label={yearView.year} onClose={closeYear}>
          <YearView view={yearView} onOpen={openEntry} onBack={closeYear} backLabel={computedBackLabel} trail={crumbTrail} />
        </EntryOverlay>
      )}
      <TabBar
        active={activeTab}
        onNav={(tab) => {
          dispatch({ type: 'reset', layers: [] });
          setTerraceRoom(null);
          navigate(tab);
        }}
      />
    </div>
  );
};
