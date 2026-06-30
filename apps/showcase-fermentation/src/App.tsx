// Ferment — a live fermentation cockpit. Responsive shell: mobile is a single
// tab view with a bottom sheet; desktop is a 3-column rail/center/inspector
// layout. Pure domain logic lives in src/lib/*; this file is orchestration +
// persistence + intent wiring.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createShippieIframeSdk } from '@shippie/iframe-sdk';
import type { FermentationBatch, FermentationState } from './lib/types.ts';
import { nowOffsetHours } from './lib/types.ts';
import { adjustBatchesTimeline } from './lib/engine.ts';
import { load, save, newId } from './lib/store.ts';
import { seedBatches } from './lib/seed.ts';
import { quickStartTemplate } from './lib/home.ts';
import { buildBatchFromTemplate } from './lib/templates.ts';
import { C, FONT } from './lib/theme.ts';
import { Icon, ICON_PATHS } from './components/Icon.tsx';
import { TimelineView } from './components/TimelineView.tsx';
import { StartBatch } from './components/StartBatch.tsx';
import { Rules } from './components/Rules.tsx';
import { Log } from './components/Log.tsx';
import { BatchList } from './components/BatchList.tsx';
import { Inspector } from './components/Inspector.tsx';
import { DetailSheet, type BatchActions } from './components/DetailSheet.tsx';
import { BackupPanel } from './components/BackupPanel.tsx';
import { backupController } from './backup/controller.ts';
import { makeBootGate } from './lib/boot-gate.ts';

// Gear icon path (not in the original icon set — defined inline for settings tab).
ICON_PATHS['gear'] =
  'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z';

type Tab = 'timeline' | 'start' | 'rules' | 'log' | 'settings';

const shippie = createShippieIframeSdk({ appId: 'app_fermentation' });

function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 800,
  );
  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 800);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return isDesktop;
}

// Placeholder used while the vault is initialising — replaced with load() result
// once backupController.init() resolves.
const defaultSentinel: FermentationState = {
  version: 1,
  roomTempC: 22,
  scrubH: 0,
  selectedBatchId: undefined,
  batches: [],
};

export function App() {
  // Defer initial load until backupController.init() has run so a fresh device
  // that auto-restores shows the restored data rather than the seed state.
  const [state, setState] = useState<FermentationState>(() => defaultSentinel);
  const [tab, setTab] = useState<Tab>('timeline');
  const now = useNow();
  const isDesktop = useIsDesktop();

  // Two-phase boot gate: render is revealed by init OR a 1.5s fallback (so a
  // slow/hanging vault status call can't trap the user on Loading); persistence
  // is enabled only once init truly settles, so the seed state can't overwrite
  // an in-flight restore on the timeout path.
  const [, bumpGate] = useState(0);
  const gateRef = useRef<ReturnType<typeof makeBootGate> | null>(null);
  if (gateRef.current === null) {
    gateRef.current = makeBootGate(() => bumpGate((n) => n + 1));
  }
  const gate = gateRef.current;

  // Boot: init the vault (may auto-restore localStorage), then read state.
  useEffect(() => {
    const timer = setTimeout(() => gate.onTimeout(), 1500);
    backupController
      .init()
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        setState(load());
        gate.onSettled();
      });
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!gate.canPersist) return;
    save(state);
    backupController.notifyChange();
  }, [state, gate.canPersist]);

  // Consume recipe-card / shopping-list — surface a note on the selected batch.
  useEffect(() => {
    const consume = (label: string) =>
      shippie.intent.subscribe(label, ({ rows }) => {
        const first = rows[0];
        const title =
          first && typeof first === 'object' && 'title' in first
            ? String((first as { title?: unknown }).title ?? '')
            : '';
        if (!title) return;
        setState((s) => {
          const target = s.selectedBatchId ?? s.batches.find((b) => b.status === 'active')?.id;
          if (!target) return s;
          return appendNote(s, target, `Linked from ${label}: ${title}`, now);
        });
      });
    const offRecipe = consume('recipe-card');
    const offShopping = consume('shopping-list');
    return () => {
      offRecipe();
      offShopping();
    };
    // `now` intentionally excluded — we only want one subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeBatches = useMemo(
    () => state.batches.filter((b) => b.status === 'active'),
    [state.batches],
  );

  // Project the timeline forward by the room temp and the look-ahead offset.
  const projectionNow = now + state.scrubH * 3_600_000;
  const projected = useMemo(
    () => adjustBatchesTimeline(activeBatches, state.roomTempC, projectionNow),
    [activeBatches, state.roomTempC, projectionNow],
  );

  // The home hero reads the timeline at the real `now` (no look-ahead offset),
  // so the "do X in Yh" headline stays honest while scrub only drives the list.
  const heroProjected = useMemo(
    () => adjustBatchesTimeline(activeBatches, state.roomTempC, now),
    [activeBatches, state.roomTempC, now],
  );

  const selectedBatch = projected.find((b) => b.id === state.selectedBatchId);

  const selectBatch = useCallback((id: string | undefined) => {
    setState((s) => ({ ...s, selectedBatchId: id }));
  }, []);

  const setRoomTemp = useCallback((value: number) => {
    setState((s) => ({ ...s, roomTempC: value }));
  }, []);

  const setScrub = useCallback((value: number) => {
    setState((s) => ({ ...s, scrubH: value }));
  }, []);

  const markDone = useCallback(
    (batchId: string) => {
      setState((s) => {
        const batch = s.batches.find((b) => b.id === batchId);
        if (!batch) return s;
        const off = nowOffsetHours(batch, now);
        const pending = batch.interventions.filter((iv) => !iv.done);
        if (pending.length === 0) return s;
        const next = [...pending].sort((a, b) => a.atH - b.atH)[0]!;
        const interventions = batch.interventions.map((iv) =>
          iv.id === next.id ? { ...iv, done: true, completedAt: now } : iv,
        );
        const noted = {
          ...batch,
          interventions,
          notes: [
            ...batch.notes,
            { id: newId(), atH: off, text: `${next.name} done`, createdAt: now },
          ],
        };
        return { ...s, batches: s.batches.map((b) => (b.id === batchId ? noted : b)) };
      });
      try {
        shippie.feel.texture('confirm');
      } catch {
        // standalone
      }
    },
    [now],
  );

  const toggleAction = useCallback(
    (batchId: string, interventionId: string) => {
      setState((s) => {
        const batch = s.batches.find((b) => b.id === batchId);
        const action = batch?.interventions.find((iv) => iv.id === interventionId);
        if (!batch || !action) return s;
        const nextDone = !action.done;
        const off = nowOffsetHours(batch, now);
        const interventions = batch.interventions.map((iv) => {
          if (iv.id !== interventionId) return iv;
          if (nextDone) return { ...iv, done: true, completedAt: now, urgent: false };
          const { completedAt: _completedAt, ...withoutCompletedAt } = iv;
          return { ...withoutCompletedAt, done: false };
        });
        const notes = nextDone
          ? [...batch.notes, { id: newId(), atH: off, text: `${action.name} done`, createdAt: now }]
          : batch.notes;
        return {
          ...s,
          batches: s.batches.map((b) =>
            b.id === batchId ? { ...b, interventions, notes } : b,
          ),
        };
      });
    },
    [now],
  );

  const removeAction = useCallback((batchId: string, interventionId: string) => {
    setState((s) => ({
      ...s,
      batches: s.batches.map((b) =>
        b.id === batchId
          ? { ...b, interventions: b.interventions.filter((iv) => iv.id !== interventionId) }
          : b,
      ),
    }));
  }, []);

  const selectAction = useCallback((batchId: string, _interventionId: string) => {
    selectBatch(batchId);
  }, [selectBatch]);

  const addNote = useCallback(
    (batchId: string, text: string) => {
      setState((s) => appendNote(s, batchId, text, now));
      const batch = state.batches.find((b) => b.id === batchId);
      try {
        shippie.intent.broadcast('fermentation-note', [
          { batchId, name: batch?.name ?? '', text, at: new Date(now).toISOString() },
        ]);
      } catch {
        // standalone
      }
    },
    [now, state.batches],
  );

  const completeBatch = useCallback((batchId: string) => {
    setState((s) => ({
      ...s,
      selectedBatchId: s.selectedBatchId === batchId ? undefined : s.selectedBatchId,
      batches: s.batches.map((b) => (b.id === batchId ? { ...b, status: 'complete' as const } : b)),
    }));
    try {
      shippie.feel.texture('complete');
      shippie.intent.broadcast('dough-ready', [{ batchId }]);
    } catch {
      // standalone
    }
  }, []);

  const archiveBatch = useCallback((batchId: string) => {
    setState((s) => ({
      ...s,
      selectedBatchId: s.selectedBatchId === batchId ? undefined : s.selectedBatchId,
      batches: s.batches.map((b) => (b.id === batchId ? { ...b, status: 'archived' as const } : b)),
    }));
  }, []);

  const startBatch = useCallback((batch: FermentationBatch) => {
    setState((s) => ({
      ...s,
      batches: [batch, ...s.batches],
      selectedBatchId: batch.id,
    }));
    setTab('timeline');
    try {
      shippie.feel.texture('milestone');
      shippie.intent.broadcast(
        batch.category === 'bread' || batch.category === 'pizza'
          ? 'dough-ferment-started'
          : 'fermentation-started',
        [{ batchId: batch.id, name: batch.name, category: batch.category }],
      );
    } catch {
      // standalone
    }
  }, []);

  // One-tap empty-state start: build a live batch from a template and show it.
  const quickStart = useCallback(
    (templateId: string) => {
      const tpl = quickStartTemplate(templateId);
      if (!tpl) return;
      startBatch(buildBatchFromTemplate(tpl, {}, now));
    },
    [now, startBatch],
  );

  const loadSampleBatches = useCallback(() => {
    setState((s) => {
      if (s.batches.length > 0) return s;
      const samples = seedBatches(now);
      return {
        ...s,
        batches: samples,
        selectedBatchId: samples[0]?.id,
      };
    });
    setTab('timeline');
    try {
      shippie.feel.texture('confirm');
    } catch {
      // standalone
    }
  }, [now]);

  const actions: BatchActions = useMemo(
    () => ({
      onMarkDone: markDone,
      onAddNote: addNote,
      onToggleAction: toggleAction,
      onRemoveAction: removeAction,
      onComplete: completeBatch,
      onArchive: archiveBatch,
      onClose: () => selectBatch(undefined),
    }),
    [markDone, addNote, toggleAction, removeAction, completeBatch, archiveBatch, selectBatch],
  );

  // Show a minimal loading state while the vault boots (usually < 50ms);
  // bounded so a slow/hanging init can't trap the user here.
  if (!gate.canRender) {
    return (
      <div className="ferment-app" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontSize: 13, color: C.muted, fontFamily: FONT.sans }}>Loading…</span>
      </div>
    );
  }

  const content = (
    <>
      {tab === 'timeline' && (
        <TimelineView
          batches={projected}
          now={projectionNow}
          heroBatches={heroProjected}
          heroNow={now}
          roomTempC={state.roomTempC}
          scrubH={state.scrubH}
          selectedBatchId={state.selectedBatchId}
          onSelect={selectBatch}
          onRoomTemp={setRoomTemp}
          onScrub={setScrub}
          onActionSelect={selectAction}
          onStartBatch={() => setTab('start')}
          onQuickStart={quickStart}
          onOpenRules={() => setTab('rules')}
          onLoadSamples={loadSampleBatches}
        />
      )}
      {tab === 'start' && (
        <StartBatch now={now} onStart={startBatch} onOpenRules={() => setTab('rules')} />
      )}
      {tab === 'rules' && <Rules roomTempC={state.roomTempC} onRoomTemp={setRoomTemp} />}
      {tab === 'log' && <Log batches={activeBatches} now={now} />}
      {tab === 'settings' && (
        <div style={{ padding: '20px 16px', maxWidth: 480, margin: '0 auto' }}>
          <BackupPanel />
        </div>
      )}
    </>
  );

  if (isDesktop) {
    return (
      <div className="ferment-app desktop">
        {/* Left rail */}
        <div
          style={{
            width: 200,
            flexShrink: 0,
            borderRight: `1px solid ${C.border}`,
            display: 'flex',
            flexDirection: 'column',
            background: C.surface,
          }}
        >
          <div style={{ height: 52, display: 'flex', alignItems: 'center', padding: '0 16px', borderBottom: `1px solid ${C.border}` }}>
            <span style={{ fontFamily: FONT.display, fontSize: 18, fontWeight: 500, color: C.ink }}>Ferment</span>
          </div>
          <Nav tab={tab} onTab={setTab} variant="rail" />
          <BatchList batches={projected} now={projectionNow} selectedBatchId={state.selectedBatchId} onSelect={selectBatch} />
        </div>

        {/* Center */}
        <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <Header roomTempC={state.roomTempC} now={now} onRoomTemp={setRoomTemp} desktop />
          <div style={{ flex: 1, overflow: 'hidden' }}>{content}</div>
        </div>

        {/* Right inspector */}
        <div
          style={{
            width: 320,
            flexShrink: 0,
            borderLeft: `1px solid ${C.border}`,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            background: C.surface,
          }}
        >
          <Inspector batch={selectedBatch} now={projectionNow} actions={actions} />
        </div>
      </div>
    );
  }

  return (
    <div className="ferment-app">
      <Header roomTempC={state.roomTempC} now={now} onRoomTemp={setRoomTemp} />
      <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>{content}</div>
      <Nav tab={tab} onTab={setTab} variant="bottom" />
      {selectedBatch && <DetailSheet batch={selectedBatch} now={projectionNow} actions={actions} />}
    </div>
  );
}

function appendNote(
  s: FermentationState,
  batchId: string,
  text: string,
  now: number,
): FermentationState {
  const batch = s.batches.find((b) => b.id === batchId);
  if (!batch) return s;
  const off = nowOffsetHours(batch, now);
  const note = { id: newId(), atH: off, text, createdAt: now };
  return {
    ...s,
    batches: s.batches.map((b) => (b.id === batchId ? { ...b, notes: [...b.notes, note] } : b)),
  };
}

function Header({
  roomTempC,
  now,
  onRoomTemp,
  desktop = false,
}: {
  roomTempC: number;
  now: number;
  onRoomTemp: (value: number) => void;
  desktop?: boolean;
}) {
  const [editingTemp, setEditingTemp] = useState(false);
  const [draftTemp, setDraftTemp] = useState(() => String(roomTempC));
  const date = new Date(now);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = date.toLocaleDateString('en-GB', { weekday: 'short', month: 'short', day: 'numeric' });
  const tempColor = roomTempC > 25 ? C.tc : roomTempC < 19 ? C.cold : C.amber;
  const commitTemp = () => {
    const parsed = parseFloat(draftTemp);
    if (Number.isFinite(parsed)) {
      onRoomTemp(Math.min(30, Math.max(14, Math.round(parsed * 2) / 2)));
    }
    setEditingTemp(false);
  };
  return (
    <div
      style={{
        height: 52,
        borderBottom: `1px solid ${C.border}`,
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        paddingTop: 'env(safe-area-inset-top)',
        background: C.surface,
        flexShrink: 0,
        gap: 12,
      }}
    >
      {!desktop ? (
        <span style={{ fontFamily: FONT.display, fontSize: 20, fontWeight: 500, color: C.ink, letterSpacing: '-0.3px', marginRight: 'auto' }}>
          Ferment
        </span>
      ) : (
        <span style={{ fontSize: 10, color: C.muted, marginRight: 'auto', letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 500 }}>
          Batch Flow
        </span>
      )}
      {editingTemp ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            commitTemp();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: 3,
            borderRadius: 5,
            background: C.bgDark,
            border: `1px solid ${C.amber}66`,
          }}
        >
          <Icon name="thermo" size={12} color={tempColor} />
          <input
            autoFocus
            aria-label="Kitchen temperature"
            type="number"
            min={14}
            max={30}
            step={0.5}
            value={draftTemp}
            onChange={(e) => setDraftTemp(e.target.value)}
            onBlur={commitTemp}
            style={{
              width: 50,
              border: 'none',
              background: 'transparent',
              color: C.mid,
              fontFamily: FONT.mono,
              fontSize: 12,
              outline: 'none',
            }}
          />
        </form>
      ) : (
        <button
          type="button"
          aria-label="Edit kitchen temperature"
          onClick={() => {
            setDraftTemp(String(roomTempC));
            setEditingTemp(true);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 11,
            color: C.mid,
            fontFamily: FONT.mono,
            padding: '4px 8px',
            borderRadius: 4,
            background: C.bgDark,
            border: `1px solid ${C.border}`,
          }}
        >
          <Icon name="thermo" size={12} color={tempColor} />
          {roomTempC}°
        </button>
      )}
      <div style={{ textAlign: 'right', lineHeight: 1.2 }}>
        <div style={{ fontFamily: FONT.mono, fontSize: 12, color: C.mid }}>{time}</div>
        <div style={{ fontSize: 9, color: C.muted, letterSpacing: '0.03em' }}>{day}</div>
      </div>
    </div>
  );
}

function Nav({ tab, onTab, variant }: { tab: Tab; onTab: (t: Tab) => void; variant: 'bottom' | 'rail' }) {
  // Rules/calculators are an implementation detail — reachable from the home and
  // the Start-a-batch flow (see onOpenRules), but kept off the primary nav.
  const tabs: Array<{ id: Tab; lbl: string; railLbl: string; ic: string }> = [
    { id: 'timeline', lbl: 'Home', railLbl: 'Home', ic: 'timeline' },
    { id: 'start', lbl: 'Start', railLbl: 'Start Batch', ic: 'plus' },
    { id: 'log', lbl: 'Log', railLbl: 'Log', ic: 'log' },
    { id: 'settings', lbl: 'Settings', railLbl: 'Settings', ic: 'gear' },
  ];

  if (variant === 'rail') {
    return (
      <div style={{ padding: '6px 0', borderBottom: `1px solid ${C.border}` }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => onTab(t.id)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '9px 14px',
              border: 'none',
              background: 'transparent',
              textAlign: 'left',
              color: tab === t.id ? C.amber : C.mid,
              fontSize: 12,
              fontWeight: tab === t.id ? 500 : 400,
              borderLeft: tab === t.id ? `2px solid ${C.amber}` : '2px solid transparent',
            }}
          >
            <Icon name={t.ic} size={13} color={tab === t.id ? C.amber : C.muted} />
            {t.railLbl}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      className="ferment-bottom-nav"
      style={{
        minHeight: 58,
        borderTop: `1px solid ${C.border}`,
        display: 'flex',
        background: C.surface,
        flexShrink: 0,
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onTab(t.id)}
          aria-current={tab === t.id ? 'page' : undefined}
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 3,
            border: 'none',
            background: 'transparent',
            color: tab === t.id ? C.amber : C.muted,
            fontSize: 9,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            paddingBottom: 4,
            borderTop: tab === t.id ? `2px solid ${C.amber}` : '2px solid transparent',
          }}
        >
          <Icon name={t.ic} size={18} color={tab === t.id ? C.amber : C.muted} />
          {t.lbl}
        </button>
      ))}
    </div>
  );
}
