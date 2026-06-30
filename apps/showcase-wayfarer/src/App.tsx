import { useEffect, useState, useRef, useSyncExternalStore } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import { resolveLocalDb } from './db/runtime.ts';
import { ensureSchema, getPassport, setPassport, getCity } from './db/queries.ts';
import { seedIfEmpty } from './db/seed.ts';
import type { PassportRow, CityRow } from './db/schema.ts';
import type { Tab } from './router.ts';
import { TabNav } from './components/TabNav.tsx';
import { OverflowMenu } from './components/OverflowMenu.tsx';
import { Explore } from './screens/Explore.tsx';
import { CityGuideScreen } from './screens/CityGuide.tsx';
import { SavedScreen } from './screens/Saved.tsx';
import { TripsScreen } from './screens/Trips.tsx';
import { NewTripScreen } from './screens/NewTrip.tsx';
import { TripDetailScreen } from './screens/TripDetail.tsx';
import { ShareScreen } from './screens/Share.tsx';
import { BrowseCitiesScreen } from './screens/BrowseCities.tsx';
import { PassportSheet } from './components/PassportSheet.tsx';
import { GeneratingOverlay } from './components/GeneratingOverlay.tsx';
import { BackupIndicator } from './components/BackupIndicator.tsx';
import { backupController } from './backup/controller.ts';
import { Toast, useToast } from './components/Toast.tsx';
import { bindTripDoc } from './sync/bind-trip.ts';
import { roomIdFor } from './sync/room-code.ts';
import { projectDocToDb } from './sync/project.ts';
import { readMeta } from './sync/trip-doc.ts';
import { getTrip } from './db/queries.ts';
import { exportAll, triggerExportDownload } from './lib/export.ts';
import { useSwipeBack } from './lib/useSwipeBack.ts';
import { getOrGenerateGuide } from './lib/guide.ts';
import type { AtlasCity } from './data/cities-atlas.ts';

type ScreenState =
  | { screen: 'home' }
  | { screen: 'city'; cityId: string }
  | { screen: 'trip'; tripId: string }
  | { screen: 'share'; tripId: string; tripName: string; shareCode: string }
  | { screen: 'newTrip' }
  | { screen: 'browse' };

export function App() {
  const [db, setDb] = useState<ShippieLocalDb | null>(null);
  const [tab, setTab] = useState<Tab>('explore');
  const [screenStack, setScreenStack] = useState<ScreenState[]>([{ screen: 'home' }]);
  const [passport, setPassportState] = useState<PassportRow | null>(null);
  const [showPassportSheet, setShowPassportSheet] = useState(false);
  const [currentCity, setCurrentCity] = useState<CityRow | null>(null);
  // Live relay peer count for the open trip → Share screen "N travellers".
  const [peerCount, setPeerCount] = useState(0);
  // Track slide direction for navigation transitions
  const [slideDir, setSlideDir] = useState<'in' | 'back' | null>(null);
  const slideTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Atlas city being generated from browse screen
  const [generatingCity, setGeneratingCity] = useState<AtlasCity | null>(null);
  const { toast, showToast, dismissToast } = useToast();
  // Ref for the scroll container — passed to TabNav for hide/reveal.
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  // Subscribe to controller snapshot for dataRevision (bumped by identity-sync reconciler).
  const { dataRevision } = useSyncExternalStore(
    backupController.subscribe,
    backupController.getSnapshot,
    backupController.getSnapshot,
  );
  // Live clock state
  const [clockTime, setClockTime] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });

  const currentScreen = screenStack[screenStack.length - 1] ?? { screen: 'home' };

  // Update clock every minute
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      setClockTime(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    (async () => {
      const raw = resolveLocalDb();
      await ensureSchema(raw);
      await seedIfEmpty(raw);
      // Resume any backup identity + wrap the DB so writes trigger auto-backup.
      const wrapped = await backupController.init(raw);
      const p = await getPassport(wrapped);
      setPassportState(p);
      if (!p) setShowPassportSheet(true);
      setDb(wrapped);
    })();
  }, []);

  // Load city when navigating to city screen
  useEffect(() => {
    if (!db || currentScreen.screen !== 'city') { setCurrentCity(null); return; }
    getCity(db, currentScreen.cityId).then(setCurrentCity).catch(console.error);
  }, [db, currentScreen]);

  const triggerSlide = (dir: 'in' | 'back') => {
    setSlideDir(dir);
    if (slideTimeout.current) clearTimeout(slideTimeout.current);
    slideTimeout.current = setTimeout(() => setSlideDir(null), 320);
  };

  const navigateToCity = (cityId: string) => {
    triggerSlide('in');
    setScreenStack((prev) => [...prev, { screen: 'city', cityId }]);
  };

  const navigateToTrip = (tripId: string) => {
    triggerSlide('in');
    setScreenStack((prev) => [...prev, { screen: 'trip', tripId }]);
  };

  const navigateToNewTrip = () => {
    triggerSlide('in');
    setScreenStack((prev) => [...prev, { screen: 'newTrip' }]);
  };

  const navigateToBrowse = () => {
    triggerSlide('in');
    setScreenStack((prev) => [...prev, { screen: 'browse' }]);
  };

  const handleAtlasCityTap = async (atlasCity: AtlasCity) => {
    if (!db) return;
    if (!passport?.nationality_code) {
      setShowPassportSheet(true);
      showToast('Set your passport first so visa notes are correct.');
      return;
    }
    setGeneratingCity(atlasCity);
    try {
      const preferences = passport?.preferences
        ? passport.preferences.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const result = await getOrGenerateGuide(
        db,
        { name: atlasCity.name, country: atlasCity.country, colour: atlasCity.colour },
        passport.nationality_code,
        preferences,
      );
      if (result.ok && result.city.id) {
        goBack();
        navigateToCity(result.city.id);
      } else if (!result.ok) {
        if (result.reason === 'offline') {
          showToast(`You're offline — connect to generate ${atlasCity.name}.`);
        } else {
          showToast("Couldn't write that guide just now — try again.");
        }
      }
    } finally {
      setGeneratingCity(null);
    }
  };

  const navigateToShare = (tripId: string, tripName: string, shareCode: string) => {
    triggerSlide('in');
    setScreenStack((prev) => [...prev, { screen: 'share', tripId, tripName, shareCode }]);
  };

  /**
   * Join-by-code: bind the doc for the code's room, wait for the first
   * synced state to carry the trip meta, then let the projector materialise
   * the local trip and navigate in. The joined trip keeps the originator's
   * trip_id as its local id and stores the share_code so a later re-open
   * re-binds to the same room.
   */
  const handleJoinByCode = async (canonicalCode: string): Promise<void> => {
    if (!db) return;
    const roomId = roomIdFor(canonicalCode);
    const bound = bindTripDoc({ roomId, passphrase: canonicalCode });

    // Resolve the originator trip id from doc meta once it arrives.
    const resolveTripId = (): string | null => {
      const meta = readMeta(bound.doc);
      const idFromMeta = bound.doc.getMap<unknown>('meta').get('trip_id');
      if (typeof idFromMeta === 'string' && idFromMeta.length > 0) return idFromMeta;
      // Fallback: if meta has a name but no trip_id, key on roomId.
      if (meta.name) return roomId;
      return null;
    };

    // Wait (bounded) for meta to arrive from a peer's state vector.
    const tripIdResolved = await new Promise<string | null>((resolve) => {
      const existing = resolveTripId();
      if (existing) { resolve(existing); return; }
      let settled = false;
      const onUpdate = () => {
        const id = resolveTripId();
        if (id && !settled) {
          settled = true;
          bound.doc.off('update', onUpdate);
          resolve(id);
        }
      };
      bound.doc.on('update', onUpdate);
      // Timeout: no peer answered in time. Resolve null so we don't hang.
      setTimeout(() => {
        if (!settled) {
          settled = true;
          bound.doc.off('update', onUpdate);
          resolve(resolveTripId());
        }
      }, 8000);
    });

    if (!tripIdResolved) {
      // No peer present / nothing synced. Tear down quietly.
      bound.destroy();
      return;
    }

    // Project the doc → local-db (creates trip + days + items), keep it bound
    // until navigation; TripDetail's own useSharedTrip re-binds on open.
    const unproject = projectDocToDb(db, tripIdResolved, bound.doc, { shareCode: canonicalCode });

    // Give the projector a moment to create the trip row, then navigate.
    for (let i = 0; i < 40; i++) {
      const t = await getTrip(db, tripIdResolved);
      if (t) break;
      await new Promise((r) => setTimeout(r, 50));
    }

    unproject();
    bound.destroy();
    navigateToTrip(tripIdResolved);
  };

  const goBack = () => {
    triggerSlide('back');
    setScreenStack((prev) => prev.length > 1 ? prev.slice(0, -1) : prev);
  };

  const hasPushedScreen = currentScreen.screen !== 'home';

  // Swipe-back gesture on pushed screens
  useSwipeBack(goBack, hasPushedScreen);

  // Push/pop history state for browser-back support
  useEffect(() => {
    if (!hasPushedScreen) return;
    try { history.pushState({ wfPushed: true }, ''); } catch { /* iframe sandbox */ }

    const onPopState = () => {
      goBack();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPushedScreen]);

  const handlePassportSelect = async (code: string, name: string, flag: string) => {
    if (!db) return;
    const p = await setPassport(db, {
      nationality_code: code,
      nationality_name: name,
      flag,
      home_currency: passport?.home_currency ?? null,
    });
    setPassportState(p);
  };

  const handlePassportChange = (updated: PassportRow) => {
    setPassportState(updated);
  };

  const handleDataCleared = async () => {
    if (!db) return;
    // Reload passport after import/clear
    const p = await getPassport(db);
    setPassportState(p);
    setShowPassportSheet(false);
  };

  if (!db) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#d9d4cc', fontFamily: "'DM Sans', sans-serif", color: '#9a9590', fontSize: 13 }}>
        Loading...
      </div>
    );
  }

  const isHome = currentScreen.screen === 'home';

  // Status bar background varies by screen
  let statusBarBg = '#0e0e0e';
  if (currentScreen.screen === 'city' && currentCity) statusBarBg = currentCity.colour;

  // Slide animation: 'in' = new screen from right, 'back' = back from left
  const pushAnimation = slideDir === 'in' ? 'wf-in .28s ease' : slideDir === 'back' ? 'wf-back .28s ease' : undefined;
  const homeAnimation = slideDir === 'back' ? 'wf-fade .25s ease' : slideDir === 'in' ? undefined : undefined;

  return (
    <div style={{ position: 'relative', minHeight: '100vh', background: '#f0ede8', display: 'flex', flexDirection: 'column', maxWidth: 430, margin: '0 auto' }}>
      {/* Status bar */}
      <div style={{
        position: 'relative', flex: '0 0 auto',
        minHeight: 44,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 22px',
        paddingTop: 'max(4px, env(safe-area-inset-top))',
        background: statusBarBg,
        color: '#fff', zIndex: 7,
      }}>
        <span data-testid="live-clock" style={{ fontWeight: 600, fontSize: 14 }}>{clockTime}</span>
        <span style={{ fontFamily: "'DM Serif Display', serif", fontStyle: 'italic', fontSize: 14, opacity: .9 }}>wayfarer.</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <BackupIndicator onOpen={() => setShowPassportSheet(true)} />
          <OverflowMenu
            onOpenPassport={() => setShowPassportSheet(true)}
            onExport={() => {
              if (!db) return;
              exportAll(db).then(triggerExportDownload).catch(console.error);
            }}
          />
        </div>
      </div>

      {/* Scroll area */}
      <div ref={scrollAreaRef} className="wf-scroll-area" style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative' }}>
        {/* Home tabs */}
        {isHome && tab === 'explore' && (
          <div style={{ animation: homeAnimation }}>
            <Explore
              db={db}
              onNavigateCity={navigateToCity}
              onOpenPassport={() => setShowPassportSheet(true)}
              passport={passport}
              onOpenBrowse={navigateToBrowse}
              dataRevision={dataRevision}
            />
          </div>
        )}
        {isHome && tab === 'saved' && (
          <div style={{ animation: homeAnimation }}>
            <SavedScreen
              db={db}
              onCreateTrip={() => {
                setTab('trips');
                navigateToNewTrip();
              }}
              onExplore={() => setTab('explore')}
              onOpenCity={navigateToCity}
              dataRevision={dataRevision}
            />
          </div>
        )}
        {isHome && tab === 'trips' && (
          <div style={{ animation: homeAnimation }}>
            <TripsScreen
              db={db}
              onOpenTrip={navigateToTrip}
              onOpenNewTrip={navigateToNewTrip}
              onJoinByCode={(code) => { handleJoinByCode(code).catch(console.error); }}
              dataRevision={dataRevision}
            />
          </div>
        )}

        {/* Push screens */}
        {currentScreen.screen === 'city' && currentCity && (
          <div style={{ animation: pushAnimation }}>
            <CityGuideScreen db={db} city={currentCity} passport={passport} onBack={goBack} onPlanHere={() => { goBack(); setTab('trips'); navigateToNewTrip(); }} />
          </div>
        )}
        {currentScreen.screen === 'trip' && (
          <div style={{ animation: pushAnimation }}>
            <TripDetailScreen
              db={db}
              tripId={currentScreen.tripId}
              onBack={goBack}
              onOpenCity={navigateToCity}
              onShareTrip={(tripId, tripName, shareCode) =>
                navigateToShare(tripId, tripName, shareCode)
              }
              onPeerCount={setPeerCount}
            />
          </div>
        )}
        {currentScreen.screen === 'share' && (
          <div style={{ animation: pushAnimation }}>
            <ShareScreen
              tripName={currentScreen.tripName}
              shareCode={currentScreen.shareCode}
              peerCount={peerCount}
              onBack={goBack}
              onCopy={() => {
                try {
                  navigator.clipboard?.writeText(currentScreen.shareCode).catch(() => {});
                } catch { /* ignore */ }
              }}
            />
          </div>
        )}
        {currentScreen.screen === 'newTrip' && (
          <div style={{ animation: pushAnimation }}>
            <NewTripScreen
              db={db}
              onBack={goBack}
              onCreated={(tripId) => {
                // Replace newTrip screen with the created trip
                setScreenStack((prev) => {
                  const withoutNew = prev.filter((s) => s.screen !== 'newTrip');
                  return [...withoutNew, { screen: 'trip', tripId }];
                });
              }}
            />
          </div>
        )}
        {currentScreen.screen === 'browse' && (
          <div style={{ animation: pushAnimation }}>
            <BrowseCitiesScreen
              passport={passport}
              onBack={goBack}
              onCitySelected={(atlasCity) => {
                handleAtlasCityTap(atlasCity).catch(console.error);
              }}
            />
          </div>
        )}

        {/* Full-screen generation overlay for atlas city tap from Browse */}
        {generatingCity && <GeneratingOverlay cityName={generatingCity.name} />}
      </div>

      {/* Bottom nav — only on home screens */}
      {isHome && <TabNav active={tab} onChange={setTab} scrollRef={scrollAreaRef} />}

      {/* Passport / settings sheet */}
      {showPassportSheet && (
        <PassportSheet
          db={db}
          currentCode={passport?.nationality_code}
          passport={passport}
          onSelect={handlePassportSelect}
          onClose={() => setShowPassportSheet(false)}
          onPassportChange={handlePassportChange}
          onDataCleared={() => { handleDataCleared().catch(console.error); }}
        />
      )}

      {/* App-level toast (for browse → generate errors) */}
      {toast && <Toast message={toast} onDismiss={dismissToast} />}
    </div>
  );
}
