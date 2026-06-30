/**
 * Vault device-transfer relay helpers.
 * Stores a sealed envelope (server-blind — the key rides in the URL fragment)
 * under a one-time D1 row that is atomically deleted on first read.
 *
 * `DELETE ... RETURNING` guarantees exactly one caller gets the row under
 * concurrent double-redeem, unlike a KV get-then-delete.
 */
import type { VaultD1 } from './identity';
import { randomBytes, bytesToHex } from './crypto';

/** The sealed transfer envelope. v, iv, and ct are all base64url strings. */
export interface TransferEnvelope {
  v: 1;
  iv: string;
  ct: string;
}

/**
 * Store a sealed envelope in vault_transfers with a TTL.
 * Returns the 24-hex-character id.
 */
export async function storeTransfer(db: VaultD1, envelope: TransferEnvelope, ttlS = 300, now = Date.now()): Promise<string> {
  const id = bytesToHex(randomBytes(12));
  await db
    .prepare('INSERT INTO vault_transfers (id, envelope, expires_at) VALUES (?, ?, ?)')
    .bind(id, JSON.stringify(envelope), now + ttlS * 1000)
    .run();
  return id;
}

/**
 * Atomically consume a transfer by id. Returns the envelope, or null if absent
 * or expired.
 */
export async function consumeTransfer(db: VaultD1, id: string, now = Date.now()): Promise<TransferEnvelope | null> {
  const res = await db
    .prepare('DELETE FROM vault_transfers WHERE id = ? AND expires_at > ? RETURNING envelope')
    .bind(id, now)
    .all<{ envelope: string }>();
  const row = res.results[0];
  if (!row) return null;
  try {
    return JSON.parse(row.envelope) as TransferEnvelope;
  } catch {
    return null;
  }
}

/**
 * Purge all expired transfer rows. Safe to call from a scheduled cron.
 */
export async function purgeExpiredTransfers(db: VaultD1, now = Date.now()): Promise<void> {
  await db
    .prepare('DELETE FROM vault_transfers WHERE expires_at <= ?')
    .bind(now)
    .run();
}

/** Type guard: checks v===1 and that iv/ct are non-empty strings. */
export function isValidEnvelope(x: unknown): x is TransferEnvelope {
  if (!x || typeof x !== 'object') return false;
  const e = x as Record<string, unknown>;
  return (
    e['v'] === 1 &&
    typeof e['iv'] === 'string' && e['iv'].length > 0 &&
    typeof e['ct'] === 'string' && e['ct'].length > 0
  );
}
