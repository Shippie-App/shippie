/**
 * Shared invite-revocation check for the runtime + package-download access gates.
 *
 * A signed invite-grant cookie proves a claim happened, but the invite behind it
 * (carried as `grant.tok`) may have since been revoked, deleted, or expired.
 * Both gates must check this or revoking a link invite never cuts off the people
 * who already claimed it. KV-cached (30s live / 1h revoked) to stay off the hot
 * path; fails OPEN on a transient D1 error (a signed cookie already proved a real
 * claim, and locking out every invitee on a DB hiccup is worse than a brief delay).
 */
import type { D1Database, KVNamespace } from '@cloudflare/workers-types';

export async function isInviteRevoked(
  db: D1Database,
  kv: KVNamespace | undefined,
  tok: string | undefined,
): Promise<boolean> {
  if (!tok) return false; // legacy grant without an invite id — can't check
  const cacheKey = `inv-rev:${tok}`;
  try {
    if (typeof kv?.get === 'function') {
      const cached = await kv.get(cacheKey);
      if (cached === 'revoked') return true;
      if (cached === 'live') return false;
    }
  } catch {
    /* ignore cache read errors and fall through to D1 */
  }
  let revoked = false;
  try {
    const row = await db
      .prepare('SELECT revoked_at AS revokedAt, expires_at AS expiresAt FROM app_invites WHERE id = ? LIMIT 1')
      .bind(tok)
      .first<{ revokedAt: string | null; expiresAt: string | null }>();
    if (!row || row.revokedAt) revoked = true;
    else if (row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) revoked = true;
  } catch {
    return false; // fail open on transient error
  }
  try {
    if (typeof kv?.put === 'function') {
      await kv.put(cacheKey, revoked ? 'revoked' : 'live', { expirationTtl: revoked ? 3600 : 30 });
    }
  } catch {
    /* best-effort cache write */
  }
  return revoked;
}
