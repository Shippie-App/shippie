/**
 * active-trips.ts — registry of trip ids that currently have an active
 * per-trip shared-doc binding (via useSharedTrip).
 *
 * Used by the identity-sync projector to DEFER writes for trips that are
 * already under the authority of a per-trip CRDT doc. While a trip is
 * actively shared+open, the trip-doc projector (projectDocToDb) is the
 * single DB writer for that trip's rows; identity-sync must yield to it
 * to avoid reverting changes that arrived via the trip relay.
 *
 * Pure in-memory — no deps, no async.
 */

const _active = new Set<string>();

/** Mark a trip as having an active per-trip shared-doc binding. */
export function registerActiveSharedTrip(tripId: string): void {
  _active.add(tripId);
}

/** Remove the active-binding mark for a trip (on teardown). */
export function unregisterActiveSharedTrip(tripId: string): void {
  _active.delete(tripId);
}

/** Returns true if the trip currently has an active per-trip shared-doc. */
export function isActivelyShared(tripId: string): boolean {
  return _active.has(tripId);
}

/** Returns the full set of currently-active trip ids (read-only view). */
export function activeSharedTripIds(): ReadonlySet<string> {
  return _active;
}
