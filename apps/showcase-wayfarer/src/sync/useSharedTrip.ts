/**
 * useSharedTrip — binds a trip Y.Doc + relay + projector for the lifetime
 * of an open shared trip, mirroring Atlas's App.tsx bind/subscribe pattern
 * (bindTripDoc → relay.subscribe → React state) but adapted to wayfarer's
 * projector model where the Y.Doc reconciles into local-db.
 *
 * Responsibilities:
 *  1. Bind ONCE per (tripId, shareCode) via a ref, so re-renders don't
 *     re-bind. Re-bind only when the trip or its code changes; destroy the
 *     previous doc/relay on change + unmount.
 *  2. Run projectDocToDb so incoming CRDT updates reconcile into local-db;
 *     fire `onReconciled` so the screen re-queries and re-renders.
 *  3. Seed the doc from the current local trip state (initTripDoc) so the
 *     first state-vector send carries the trip to peers.
 *  4. Expose the relay peer count and the apply* write helpers; when shared,
 *     the caller routes writes through these (projector is the single DB
 *     writer) instead of writing to local-db directly.
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import type {
  TripRow, TripDayRow, TripCityRow, ItineraryItemRow, ExpenseRow,
} from '../db/schema.ts';
import {
  listTripDays, listTripCities, listDayItems, listTripExpenses,
} from '../db/queries.ts';
import { bindTripDoc, type BoundTripDoc } from './bind-trip.ts';
import { roomIdFor } from './room-code.ts';
import {
  initTripDoc, applyAddItem, applyRemoveItem, applyAddExpense,
} from './trip-doc.ts';
import { projectDocToDb } from './project.ts';
import type { RelayState } from './relay-provider.ts';
import {
  registerActiveSharedTrip,
  unregisterActiveSharedTrip,
} from './active-trips.ts';

export interface SharedTripHandle {
  /** True while a shared doc is bound. */
  shared: boolean;
  /** Live peer count from the relay (others, self excluded). */
  peerCount: number;
  /** Relay connection status, or null when not shared. */
  status: RelayState['status'] | null;
  /** Apply an itinerary-item add to the shared doc (projector writes db). */
  applyItem: (item: ItineraryItemRow) => void;
  /** Apply an itinerary-item remove (tombstone) to the shared doc. */
  removeItem: (id: string) => void;
  /** Apply an expense add to the shared doc. */
  applyExpenseToDoc: (exp: ExpenseRow) => void;
}

interface Binding {
  tripId: string;
  code: string;
  bound: BoundTripDoc;
  unproject: () => void;
}

export interface UseSharedTripArgs {
  db: ShippieLocalDb;
  /** The currently open trip, or null while loading. */
  trip: TripRow | null;
  /** Called whenever the projector reconciles incoming updates into db. */
  onReconciled?: () => void;
  /** Optional override for the signal base URL (tests pass a fake/empty). */
  signalUrlBase?: string;
  /**
   * When false, do NOT attach the relay (local doc only). Used by tests so
   * no WebSocket is opened; production leaves this true.
   */
  attachRelay?: boolean;
}

export function useSharedTrip({
  db, trip, onReconciled, signalUrlBase, attachRelay = true,
}: UseSharedTripArgs): SharedTripHandle {
  const bindingRef = useRef<Binding | null>(null);
  const [peerCount, setPeerCount] = useState(0);
  const [status, setStatus] = useState<RelayState['status'] | null>(null);

  const tripId = trip?.id ?? null;
  const code = trip?.share_code ?? null;

  // Stable callback ref so the effect doesn't re-run when onReconciled changes identity.
  const onReconciledRef = useRef(onReconciled);
  onReconciledRef.current = onReconciled;

  useEffect(() => {
    // Tear down a stale binding (different trip or code, or no longer shared).
    const current = bindingRef.current;
    const needsBinding = !!(tripId && code);

    if (current && (!needsBinding || current.tripId !== tripId || current.code !== code)) {
      current.unproject();
      current.bound.destroy();
      unregisterActiveSharedTrip(current.tripId);
      bindingRef.current = null;
      setPeerCount(0);
      setStatus(null);
    }

    if (!needsBinding || bindingRef.current) return;
    if (!tripId || !code || !trip) return;

    const roomId = roomIdFor(code);
    const bound = bindTripDoc({
      roomId,
      passphrase: attachRelay ? code : undefined,
      signalUrlBase,
    });

    // Provisional binding so a fast trip-change/unmount can still tear down
    // before the async seed finishes.
    let unproject: (() => void) | null = null;
    let unsub: (() => void) | null = null;
    let cancelled = false;
    const placeholder: Binding = {
      tripId, code, bound,
      unproject: () => {
        cancelled = true;
        unsub?.();
        unproject?.();
        unregisterActiveSharedTrip(tripId);
      },
    };
    bindingRef.current = placeholder;

    void (async () => {
      // CRITICAL ORDERING: seed the doc from the originator's local state
      // BEFORE starting the projector. The projector treats rows absent from
      // the doc as deletions; if it ran first against an empty doc it would
      // wipe the originator's existing itinerary. initTripDoc is idempotent
      // and only fills empty keys, so a joiner's already-populated doc is
      // untouched.
      const [days, cities, exps] = await Promise.all([
        listTripDays(db, tripId),
        listTripCities(db, tripId),
        listTripExpenses(db, tripId),
      ]);
      const items: ItineraryItemRow[] = [];
      for (const d of days) items.push(...await listDayItems(db, d.id));
      // Wait for local IndexedDB persistence to load any prior shared state.
      await bound.whenSynced.catch(() => {});
      if (cancelled) return;
      initTripDoc(bound.doc, trip, days, items, exps, cities);

      // Now start projecting incoming updates into local-db.
      // Register the trip as actively shared so the identity-sync projector
      // defers to this trip-doc for its rows.
      registerActiveSharedTrip(tripId);
      unproject = projectDocToDb(db, tripId, bound.doc, {
        shareCode: code,
        onReconciled: () => onReconciledRef.current?.(),
      });

      if (bound.relay) {
        unsub = bound.relay.subscribe((s) => {
          setPeerCount(s.peerCount);
          setStatus(s.status);
        });
      }
    })();
  }, [db, tripId, code, trip, signalUrlBase, attachRelay]);

  // Unmount cleanup.
  useEffect(() => () => {
    const current = bindingRef.current;
    if (current) {
      current.unproject();
      current.bound.destroy();
      unregisterActiveSharedTrip(current.tripId);
      bindingRef.current = null;
    }
  }, []);

  const applyItem = useCallback((item: ItineraryItemRow) => {
    const b = bindingRef.current;
    if (b) applyAddItem(b.bound.doc, item);
  }, []);

  const removeItem = useCallback((id: string) => {
    const b = bindingRef.current;
    if (b) applyRemoveItem(b.bound.doc, id);
  }, []);

  const applyExpenseToDoc = useCallback((exp: ExpenseRow) => {
    const b = bindingRef.current;
    if (b) applyAddExpense(b.bound.doc, exp);
  }, []);

  return {
    shared: !!(tripId && code),
    peerCount,
    status,
    applyItem,
    removeItem,
    applyExpenseToDoc,
  };
}

// Re-export types the screens may want
export type { TripDayRow, TripCityRow };
