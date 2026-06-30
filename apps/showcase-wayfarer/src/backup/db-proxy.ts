import type { ShippieLocalDb } from '@shippie/local-runtime-contract';
import {
  PASSPORT_TABLE,
  TRIPS_TABLE,
  TRIP_CITIES_TABLE,
  TRIP_DAYS_TABLE,
  ITINERARY_ITEMS_TABLE,
  SAVES_TABLE,
  EXPENSES_TABLE,
} from '../db/schema.ts';

const BACKUP_TABLES = new Set<string>([
  PASSPORT_TABLE, TRIPS_TABLE, TRIP_CITIES_TABLE, TRIP_DAYS_TABLE, ITINERARY_ITEMS_TABLE, SAVES_TABLE, EXPENSES_TABLE,
]);
const WRITE_METHODS = new Set(['insert', 'update', 'delete', 'save']);

/**
 * Wrap a local DB so that any write to a backup-relevant table calls `notify()`
 * after it succeeds. This is the single hook that makes "back up after every
 * change" work without instrumenting each call site. Writes to `cities`
 * (regenerable, excluded from backup) and all reads pass through untouched.
 *
 * The optional `onWrite` callback fires after each successful write to a backup
 * table with (method, table, args) so callers can mirror the change into a CRDT
 * doc without instrumenting each write site.
 */
export function wrapDbWithBackupNotify(
  db: ShippieLocalDb,
  notify: () => void,
  onWrite?: (method: string, table: string, args: unknown[]) => void,
): ShippieLocalDb {
  return new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && WRITE_METHODS.has(prop) && typeof value === 'function') {
        return async (...args: unknown[]) => {
          const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          if (typeof args[0] === 'string' && BACKUP_TABLES.has(args[0])) {
            notify();
            onWrite?.(prop, args[0], args);
          }
          return result;
        };
      }
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  }) as ShippieLocalDb;
}
