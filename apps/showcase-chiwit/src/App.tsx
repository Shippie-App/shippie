import { useEffect, useMemo, useRef, useState } from 'react';
import { createShippieIframeSdk } from '@shippie/iframe-sdk';
import { createLocalNavigation } from '@shippie/sdk/wrapper';
import { IntentToastHost, type IntentSubscription } from '@shippie/showcase-kit-v2';
import { MATCHERS } from './IntentMatchers';
import { loadState, debouncedSave } from './lib/store';
import { maybeGenerateLetter } from './lib/letter';
import { makeBootGate } from './lib/boot-gate';
import { initialScreen } from './lib/initial-screen';
import type { ChiwitState, AmbientEvent, MoodWord } from './lib/store';
import { Path } from './screens/Path';
import { Today } from './screens/Today';
import { Garden } from './screens/Garden';
import { Letter } from './screens/Letter';
import { DataScreen } from './screens/DataScreen';
import { NavBar } from './components/NavBar';
import { backupController } from './backup/controller.ts';

export type Screen = 'path' | 'today' | 'garden' | 'letter' | 'data';

const shippie = createShippieIframeSdk({ appId: 'app_chiwit' });

// Adapt shippie.intent.subscribe (per-kind) to the IntentSubscription shape
// expected by IntentToastHost. IntentBroadcast has `intent` + `rows`;
// IntentLike has `kind`. We register one listener per matched kind.
const MATCHED_KINDS = MATCHERS.map((m) => m.kind);

const intentSource: IntentSubscription = {
  subscribe(cb) {
    const unsubs = MATCHED_KINDS.map((kind) =>
      shippie.intent.subscribe(kind, (broadcast) => {
        cb({
          kind: broadcast.intent,
          payload: (broadcast.rows?.[0] as Record<string, unknown>) ?? {},
        });
      })
    );
    return () => unsubs.forEach((u) => u());
  },
};

export function App() {
  const [state, setState] = useState<ChiwitState>(() => {
    const loaded = loadState();
    return maybeGenerateLetter(loaded);
  });

  // Two-phase boot gate: render is revealed by init OR a 1.5s fallback (so a
  // slow/hanging vault status call can't trap the user on a loading screen);
  // persistence is enabled only once init has truly settled — this is what stops
  // an initial empty state from silently overwriting an auto-restored journal.
  const [, bumpGate] = useState(0);
  const gateRef = useRef<ReturnType<typeof makeBootGate> | null>(null);
  if (gateRef.current === null) {
    gateRef.current = makeBootGate(() => bumpGate((n) => n + 1));
  }
  const gate = gateRef.current;

  // Boot vault: resume identity, auto-restore if empty, then re-read so the
  // restored journal is shown rather than the seed state.
  useEffect(() => {
    const timer = setTimeout(() => gate.onTimeout(), 1500);
    backupController.init()
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        setState(maybeGenerateLetter(loadState()));
        gate.onSettled();
      });
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist only once init has settled — never before, so the boot empty state
  // can't clobber a restore that is still in flight.
  useEffect(() => {
    if (!gate.canPersist) return;
    debouncedSave(state);
    backupController.notifyChange();
  }, [state, gate.canPersist]);

  // Screen navigation. Mood-first: a brand-new user opens on the daily
  // check-in (`today`); a returning user who already chose a path keeps their
  // coach home (`path`). Computed once from the synchronously-loaded state so
  // the boot gate stays untouched — a slow vault restore never yanks a user
  // off the screen they navigated to.
  const bootScreen = useRef<Screen | null>(null);
  if (bootScreen.current === null) bootScreen.current = initialScreen(state);
  const [screen, setScreen] = useState<Screen>(bootScreen.current);
  const nav = useMemo(
    () =>
      createLocalNavigation<Screen>(
        bootScreen.current as Screen,
        (next) => setScreen(next),
      ),
    [],
  );
  useEffect(() => () => nav.destroy(), [nav]);

  // Subscribe to matched intents and fold into ambient state
  useEffect(() => {
    const unsubs = MATCHED_KINDS.map((kind) =>
      shippie.intent.subscribe(kind, (broadcast) => {
        const event: AmbientEvent = {
          kind: broadcast.intent,
          sourceApp: broadcast.providerAppId ?? 'unknown',
          at: Date.now(),
          payload: (broadcast.rows?.[0] as Record<string, unknown>) ?? {},
        };
        setState((prev) => ({ ...prev, ambient: [...prev.ambient, event] }));
      })
    );
    return () => unsubs.forEach((u) => u());
  }, []);

  // Mood broadcast
  function broadcastMood(word: MoodWord, note?: string) {
    const RANK: Record<MoodWord, number> = { heavy: 1, low: 2, okay: 3, light: 4, bright: 5 };
    shippie.intent.broadcast('mood-logged', [{
      score: RANK[word],
      label: word,
      note,
      logged_at: new Date().toISOString(),
    }]);
  }

  function broadcastHydration() {
    shippie.intent.broadcast('hydration-logged', [{ amountMl: 250, logged_at: new Date().toISOString() }]);
  }

  function broadcastSleep(hours: number) {
    shippie.intent.broadcast('sleep-logged', [{ hours, logged_at: new Date().toISOString() }]);
  }

  function broadcastMovement() {
    shippie.intent.broadcast('workout-completed', [{ logged_at: new Date().toISOString() }]);
  }

  function broadcastMindful(kind: string) {
    shippie.intent.broadcast('mindful-session', [{ kind, logged_at: new Date().toISOString() }]);
  }

  function broadcastSymptom(label: string) {
    shippie.intent.broadcast('symptom-logged', [{ label, logged_at: new Date().toISOString() }]);
  }

  function broadcastEnergy(word: string) {
    shippie.intent.broadcast('body-metrics-logged', [{ metric: 'energy', label: word, logged_at: new Date().toISOString() }]);
  }

  if (!gate.canRender) {
    return (
      <div className="chiwit-app" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <span style={{ fontSize: 13, opacity: 0.6 }}>Loading…</span>
      </div>
    );
  }

  return (
    <div className="chiwit-app">
      <IntentToastHost source={intentSource} matchers={MATCHERS} position="top" />
      {screen === 'path' && (
        <Path
          state={state}
          setState={setState}
          shippie={shippie}
          onCheckIn={() => { void nav.navigate('today'); setScreen('today'); }}
        />
      )}
      {screen === 'today' && (
        <Today
          state={state}
          setState={setState}
          onBroadcastMood={broadcastMood}
          onBroadcastHydration={broadcastHydration}
          onBroadcastSleep={broadcastSleep}
          onBroadcastMovement={broadcastMovement}
          onBroadcastMindful={broadcastMindful}
          onBroadcastSymptom={broadcastSymptom}
          onBroadcastEnergy={broadcastEnergy}
          shippie={shippie}
          onGoPath={() => { void nav.navigate('path'); setScreen('path'); }}
          onGoData={() => { void nav.navigate('data'); setScreen('data'); }}
        />
      )}
      {screen === 'garden' && <Garden state={state} setState={setState} onGoToday={() => { void nav.navigate('today'); setScreen('today'); }} />}
      {screen === 'letter' && <Letter state={state} setState={setState} shippie={shippie} />}
      {screen === 'data' && <DataScreen state={state} setState={setState} />}
      <NavBar current={screen} onChange={(s) => { void nav.navigate(s); setScreen(s); }} />
    </div>
  );
}
