/**
 * Vault usage aggregator — anonymous aggregate metrics only.
 *
 * INVARIANT: none of these queries select `account_id` or any other
 * identity column. All figures are aggregate counts and byte sums.
 * A vault identity is a hash of a public key — Shippie does not know
 * who it belongs to, and this module ensures that guarantee is
 * maintained at the reporting layer too.
 *
 * Kept in its own module (not a route file) so it can be unit-tested
 * independently of SvelteKit's route loader machinery.
 */

export interface VaultByAppRow {
  appSlug: string;
  backups: number;
  bytes: number;
}

export interface VaultOverview {
  /** Total distinct vault identities registered. */
  users: number;
  /** Identities created in the last 7 days. */
  signups7d: number;
  /** Identities created in the last 30 days. */
  signups30d: number;
  /** Total encrypted backup objects stored. */
  objects: number;
  /** Sum of all object sizes in bytes (ciphertext, not plaintext). */
  bytes: number;
  /** Average object size in bytes. */
  avgBytes: number;
  /** Largest single object in bytes. */
  maxBytes: number;
  /** Active sessions (not revoked, not expired). */
  activeSessions: number;
  /** Pending transfer envelopes (epoch-ms expiry, not datetime string). */
  pendingTransfers: number;
  /** Backups broken down by app slug, largest first. */
  byApp: VaultByAppRow[];
}

type CountRow = { n: number };
type CountBytesRow = { n: number; bytes: number; avg: number; max: number };
type ByAppRow = { app_slug: string; backups: number; bytes: number };

// D1 binding type — minimal interface matching the raw D1 API used elsewhere
// in the admin surface (see admin/analytics/+page.server.ts).
interface D1Like {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
    };
    first<T>(): Promise<T | null>;
    all<T>(): Promise<{ results: T[] }>;
  };
}

export async function vaultOverview(db: D1Like): Promise<VaultOverview> {
  const now = Date.now(); // integer epoch-ms for vault_transfers.expires_at

  const [
    usersRow,
    signups7dRow,
    signups30dRow,
    objectsRow,
    byAppResult,
    sessionsRow,
    transfersRow,
  ] = await Promise.all([
    db
      .prepare(`SELECT COUNT(*) AS n FROM vault_identities`)
      .first<CountRow>(),

    db
      .prepare(
        `SELECT COUNT(*) AS n FROM vault_identities WHERE created_at >= date('now', '-7 days')`,
      )
      .first<CountRow>(),

    db
      .prepare(
        `SELECT COUNT(*) AS n FROM vault_identities WHERE created_at >= date('now', '-30 days')`,
      )
      .first<CountRow>(),

    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS bytes, COALESCE(AVG(size),0) AS avg, COALESCE(MAX(size),0) AS max FROM vault_objects`,
      )
      .first<CountBytesRow>(),

    db
      .prepare(
        `SELECT app_slug, COUNT(*) AS backups, COALESCE(SUM(size),0) AS bytes FROM vault_objects GROUP BY app_slug ORDER BY bytes DESC`,
      )
      .all<ByAppRow>(),

    db
      .prepare(
        `SELECT COUNT(*) AS n FROM vault_sessions WHERE revoked_at IS NULL AND expires_at > datetime('now')`,
      )
      .first<CountRow>(),

    db
      .prepare(
        `SELECT COUNT(*) AS n FROM vault_transfers WHERE expires_at > ?`,
      )
      .bind(now)
      .first<CountRow>(),
  ]);

  return {
    users: Number(usersRow?.n ?? 0),
    signups7d: Number(signups7dRow?.n ?? 0),
    signups30d: Number(signups30dRow?.n ?? 0),
    objects: Number(objectsRow?.n ?? 0),
    bytes: Number(objectsRow?.bytes ?? 0),
    avgBytes: Number(objectsRow?.avg ?? 0),
    maxBytes: Number(objectsRow?.max ?? 0),
    activeSessions: Number(sessionsRow?.n ?? 0),
    pendingTransfers: Number(transfersRow?.n ?? 0),
    byApp: (byAppResult.results ?? []).map((r) => ({
      appSlug: r.app_slug,
      backups: Number(r.backups ?? 0),
      bytes: Number(r.bytes ?? 0),
    })),
  };
}
