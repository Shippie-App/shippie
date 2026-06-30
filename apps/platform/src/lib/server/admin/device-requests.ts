/**
 * Admin device-approval request helpers.
 *
 * Flow: a NEW device calls createDeviceRequest() → gets back a short human code +
 * a requestId it can poll with. An ALREADY-VERIFIED device calls approveDeviceRequest()
 * with that code. The new device polls consumeApprovedRequest() with its requestId;
 * once approved it gets its newMarker (one-time) and the row is atomically deleted.
 *
 * Uses the same VaultD1 interface + DELETE…RETURNING atomic pattern as vault/transfer.ts.
 */
import type { VaultD1 } from '../vault/identity';
import { randomBytes, bytesToHex } from '../vault/crypto';

const DEFAULT_TTL_S = 300; // 5 minutes
const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const CODE_LEN = 6;

/** Generate a random human-readable code of uppercase letters + digits. */
function generateCode(): string {
  const bytes = randomBytes(CODE_LEN);
  let code = '';
  for (let i = 0; i < CODE_LEN; i++) {
    code += CODE_CHARS[bytes[i]! % CODE_CHARS.length];
  }
  return code;
}

export interface CreateDeviceRequestResult {
  requestId: string;
  code: string;
}

/**
 * Insert a pending device-approval request.
 * Returns the requestId (for polling) and the short code (to display on-screen).
 */
export async function createDeviceRequest(
  db: VaultD1,
  opts: { newMarker: string; ttlS?: number; now?: number },
): Promise<CreateDeviceRequestResult> {
  const { newMarker, ttlS = DEFAULT_TTL_S, now = Date.now() } = opts;
  const requestId = bytesToHex(randomBytes(16));
  const code = generateCode();
  const expiresAt = now + ttlS * 1000;
  await db
    .prepare(
      'INSERT INTO shippie_admin_device_requests (request_id, code, new_marker, expires_at) VALUES (?, ?, ?, ?)',
    )
    .bind(requestId, code, newMarker, expiresAt)
    .run();
  return { requestId, code };
}

export interface ApproveDeviceRequestResult {
  requestId: string;
  newMarker: string;
}

/**
 * Approve the pending non-expired request matching `code`.
 * Atomically marks it approved (UPDATE … WHERE status='pending' AND expires_at > now RETURNING).
 * Returns the requestId + newMarker, or null if no matching pending/valid row.
 */
export async function approveDeviceRequest(
  db: VaultD1,
  code: string,
  now = Date.now(),
): Promise<ApproveDeviceRequestResult | null> {
  const res = await db
    .prepare(
      "UPDATE shippie_admin_device_requests SET status = 'approved', approved_at = datetime('now') WHERE code = ? AND expires_at > ? AND status = 'pending' RETURNING request_id, new_marker",
    )
    .bind(code, now)
    .all<{ request_id: string; new_marker: string }>();
  const row = res.results[0];
  if (!row) return null;
  return { requestId: row.request_id, newMarker: row.new_marker };
}

export interface ConsumeApprovedRequestResult {
  newMarker: string;
}

/**
 * Poll by the NEW device: if the request is approved, atomically delete and return newMarker (one-time).
 * Returns null if pending, expired, gone, or unknown.
 */
export async function consumeApprovedRequest(
  db: VaultD1,
  requestId: string,
  now = Date.now(),
): Promise<ConsumeApprovedRequestResult | null> {
  const res = await db
    .prepare(
      "DELETE FROM shippie_admin_device_requests WHERE request_id = ? AND status = 'approved' AND expires_at > ? RETURNING new_marker",
    )
    .bind(requestId, now)
    .all<{ new_marker: string }>();
  const row = res.results[0];
  if (!row) return null;
  return { newMarker: row.new_marker };
}

/**
 * Remove all expired rows. Safe to call from a scheduled cron.
 */
export async function purgeExpiredDeviceRequests(db: VaultD1, now = Date.now()): Promise<void> {
  await db
    .prepare('DELETE FROM shippie_admin_device_requests WHERE expires_at <= ?')
    .bind(now)
    .run();
}
