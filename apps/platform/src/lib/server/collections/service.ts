import type { D1Database, KVNamespace } from '@cloudflare/workers-types';
import { sha256Hex } from '$server/crypto/sha256';

/**
 * Sealed-collection backbone (Phase A — pragmatic).
 *
 * A collection is a write-only inbox: many submitters write one OPAQUE `blob`
 * each, and only the collector (read token or owner) reads them back. The blob
 * is agnostic to plaintext-JSON (pragmatic) vs ciphertext (sealed) — the
 * encryption layer is added on top by another track, so there is NO crypto
 * here, just the blob store + lifecycle + abuse limits.
 *
 * Mirrors `drops/service.ts`: `hashIp`/`clientIp`, the D1 rate-limit query
 * shape, the state/410/451/404 gates, and the `suspend…`/`purge…StateCache`
 * KV-purge kill switch.
 */

export type CollectionStateName = 'open' | 'closed' | 'expired' | 'suspended' | 'missing';

const MAX_BLOB_BYTES = 64 * 1024; // 64KB per submission.
const DEFAULT_MAX_PER_SUBMITTER = 1;
const DEFAULT_TTL_DAYS = 30;

const textEncoder = new TextEncoder();

export interface CreateCollectionInput {
  db: D1Database;
  ownerUserId?: string | null;
  kind: string;
  opensAt?: string | null;
  closesAt?: string | null;
  expiresAt?: string | null;
  maxPerSubmitter?: number | null;
  maxTotal?: number | null;
  /** The creator's headline question, surfaced to responders. Stored verbatim. */
  prompt?: string | null;
  /** JSON array of the structured-reply schema: [{id,label,type,options?,required}]. Stored as-is. */
  fields?: string | null;
  /** Optional label for the reply bar on the served Drop (e.g. "RSVP →"). Null → default "Reply →". */
  replyCta?: string | null;
}

export interface CreateCollectionResult {
  id: string;
  readToken: string;
  expiresAt: string;
}

export interface SubmitToCollectionInput {
  db: D1Database;
  id: string;
  blob: unknown;
  ipHash?: string | null;
}

export type SubmitToCollectionResult =
  | { ok: true; status: 201; receiptId: string }
  | { ok: false; status: number; error: string; reason?: string; retryAfterMs?: number };

export interface ReadCollectionInput {
  db: D1Database;
  id: string;
  readToken?: string | null;
  ownerUserId?: string | null;
}

export interface CollectionSubmissionView {
  id: string;
  blob: string;
  createdAt: string;
}

export type ReadCollectionResult =
  | { ok: true; status: 200; submissions: CollectionSubmissionView[] }
  | { ok: false; status: number; error: string };

interface CollectionRow {
  id: string;
  owner_user_id: string | null;
  kind: string;
  read_token_hash: string;
  opens_at: string | null;
  closes_at: string | null;
  expires_at: string;
  max_per_submitter: number | null;
  max_total: number | null;
  state: string;
}

/**
 * Create a collection. Generates the id + a one-time read token, stores only
 * the token's sha256 hash (never the plaintext), and returns the plaintext
 * token to the collector once.
 */
export async function createCollection(input: CreateCollectionInput): Promise<CreateCollectionResult> {
  const id = mintCollectionId();
  const readToken = `shpc_${randomHex(32)}`;
  const readTokenHash = await sha256Hex(textEncoder.encode(readToken));
  const expiresAt = normalizeExpiry(input.expiresAt);
  const maxPerSubmitter = clampPositiveInt(input.maxPerSubmitter, DEFAULT_MAX_PER_SUBMITTER);
  const maxTotal = input.maxTotal == null ? null : clampPositiveInt(input.maxTotal, null);
  const now = new Date().toISOString();

  await input.db
    .prepare(
      `INSERT INTO collections (
        id, owner_user_id, kind, read_token_hash, opens_at, closes_at,
        expires_at, max_per_submitter, max_total, prompt, fields, reply_cta, state, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .bind(
      id,
      input.ownerUserId ?? null,
      input.kind,
      readTokenHash,
      input.opensAt ?? null,
      input.closesAt ?? null,
      expiresAt,
      maxPerSubmitter,
      maxTotal,
      input.prompt ?? null,
      input.fields ?? null,
      input.replyCta ?? null,
      now,
    )
    .run();

  return { id, readToken, expiresAt };
}

/**
 * Write-only submit. Enforces existence + `open` state, the
 * `opens_at..closes_at` window, `max_per_submitter` (by submitter_hash),
 * `max_total` (all submissions), a 64KB text blob cap, and never returns any
 * other submission. Returns a receipt id.
 */
export async function submitToCollection(input: SubmitToCollectionInput): Promise<SubmitToCollectionResult> {
  const id = normalizeCollectionId(input.id);
  if (!id) return { ok: false, status: 404, error: 'collection_not_found' };

  const blob = coerceBlob(input.blob);
  if (blob == null) {
    return { ok: false, status: 400, error: 'invalid_blob', reason: 'Submission must be a text blob.' };
  }
  if (textEncoder.encode(blob).byteLength > MAX_BLOB_BYTES) {
    return { ok: false, status: 413, error: 'blob_too_large', reason: 'Submission exceeds the 64KB limit.' };
  }

  const row = await loadCollectionRow(input.db, id);
  if (!row) return { ok: false, status: 404, error: 'collection_not_found' };

  const state = computeCollectionState(row);
  if (state === 'expired') {
    await markCollectionExpired(input.db, id);
    return { ok: false, status: 410, error: 'collection_expired', reason: 'This collection has expired.' };
  }
  if (state === 'suspended') {
    return { ok: false, status: 451, error: 'collection_suspended', reason: 'This collection is suspended.' };
  }

  const now = Date.now();
  if (row.opens_at && Date.parse(row.opens_at) > now) {
    return { ok: false, status: 410, error: 'window_not_open', reason: 'The submission window has not opened yet.' };
  }
  // Closing the window keeps the collection readable but rejects new writes.
  if (state === 'closed' || (row.closes_at && Date.parse(row.closes_at) <= now)) {
    return { ok: false, status: 410, error: 'window_closed', reason: 'The submission window is closed.' };
  }

  // Per-collection total cap is the real backstop (per-submitter is ip-hash
  // based and bypassable via rotating proxies).
  if (row.max_total != null) {
    const total = await countSubmissions(input.db, id, null);
    if (total >= row.max_total) {
      return { ok: false, status: 429, error: 'collection_full', reason: 'This collection is full.' };
    }
  }
  if (row.max_per_submitter != null && input.ipHash) {
    const mine = await countSubmissions(input.db, id, input.ipHash);
    if (mine >= row.max_per_submitter) {
      return {
        ok: false,
        status: 429,
        error: 'max_per_submitter',
        reason: 'You have already submitted to this collection.',
      };
    }
  }

  const receiptId = mintSubmissionId();
  await input.db
    .prepare(
      `INSERT INTO collection_submissions (id, collection_id, blob, submitter_hash, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(receiptId, id, blob, input.ipHash ?? null, new Date().toISOString())
    .run();

  return { ok: true, status: 201, receiptId };
}

/**
 * Collector-only read. Returns every submission for local rendering. Requires
 * a valid read token OR the owner session; 401 without any credential, 403
 * with a wrong one, 404 missing, 410 expired.
 */
export async function readCollection(input: ReadCollectionInput): Promise<ReadCollectionResult> {
  const id = normalizeCollectionId(input.id);
  if (!id) return { ok: false, status: 404, error: 'collection_not_found' };

  const row = await loadCollectionRow(input.db, id);
  if (!row) return { ok: false, status: 404, error: 'collection_not_found' };

  if (!input.readToken && !input.ownerUserId) {
    return { ok: false, status: 401, error: 'read_token_required' };
  }
  const allowed = await isCollector(row, input.ownerUserId, input.readToken);
  if (!allowed) return { ok: false, status: 403, error: 'forbidden' };

  const state = computeCollectionState(row);
  if (state === 'expired') {
    await markCollectionExpired(input.db, id);
    return { ok: false, status: 410, error: 'collection_expired' };
  }

  const result = await input.db
    .prepare(
      `SELECT id, blob, created_at
       FROM collection_submissions
       WHERE collection_id = ?
       ORDER BY created_at ASC`,
    )
    .bind(id)
    .all<{ id: string; blob: string; created_at: string }>();

  return {
    ok: true,
    status: 200,
    submissions: (result.results ?? []).map((s) => ({
      id: s.id,
      blob: s.blob,
      createdAt: s.created_at,
    })),
  };
}

/**
 * Collector moderation: hide/remove a single submission (the abuse escape
 * hatch). Requires a valid read token or the owner session.
 */
export async function purgeSubmission(input: {
  db: D1Database;
  id: string;
  submissionId: string;
  readToken?: string | null;
  ownerUserId?: string | null;
}): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const id = normalizeCollectionId(input.id);
  if (!id) return { ok: false, status: 404, error: 'collection_not_found' };

  const row = await loadCollectionRow(input.db, id);
  if (!row) return { ok: false, status: 404, error: 'collection_not_found' };

  if (!input.readToken && !input.ownerUserId) {
    return { ok: false, status: 401, error: 'read_token_required' };
  }
  const allowed = await isCollector(row, input.ownerUserId, input.readToken);
  if (!allowed) return { ok: false, status: 403, error: 'forbidden' };

  await input.db
    .prepare(`DELETE FROM collection_submissions WHERE collection_id = ? AND id = ?`)
    .bind(id, input.submissionId)
    .run();
  return { ok: true, status: 200 };
}

/**
 * Close the submission window: keeps the collection readable but rejects new
 * writes (submit returns 410 `window_closed`).
 */
export async function closeCollection(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
  ownerUserId?: string | null;
  readToken?: string | null;
}): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const id = normalizeCollectionId(input.id);
  if (!id) return { ok: false, status: 404, error: 'collection_not_found' };
  const row = await loadCollectionRow(input.db, id);
  if (!row) return { ok: false, status: 404, error: 'collection_not_found' };
  if (!input.readToken && !input.ownerUserId) return { ok: false, status: 401, error: 'read_token_required' };
  const allowed = await isCollector(row, input.ownerUserId, input.readToken);
  if (!allowed) return { ok: false, status: 403, error: 'forbidden' };

  await input.db
    .prepare(`UPDATE collections SET state = 'closed' WHERE id = ? AND state = 'open'`)
    .bind(id)
    .run();
  await purgeCollectionStateCache(input.kv, id);
  return { ok: true, status: 200 };
}

/**
 * Internal, authz-free close. The CALLER must already have proven control of
 * the resource (e.g. the drop-level delete authz). Used by the anonymous-drop
 * delete cascade: an anonymous collecting drop has `owner_user_id = null`, so
 * the owner/read-token `closeCollection` path would 401 and leave the bound
 * collection open after its drop is deleted. This skips the re-check (the drop
 * authz is the authorization) and just closes + purges the cache.
 */
export async function closeCollectionUnchecked(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
}): Promise<void> {
  const id = normalizeCollectionId(input.id);
  if (!id) return;
  await input.db
    .prepare(`UPDATE collections SET state = 'closed' WHERE id = ? AND state = 'open'`)
    .bind(id)
    .run();
  await purgeCollectionStateCache(input.kv, id);
}

/**
 * Suspend a collection (moderation kill switch). Writes `suspended` to D1 and
 * purges the KV cache so the next request fails closed — no stale `open`
 * window. Mirrors `suspendDrop`.
 */
export async function suspendCollection(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
  reason?: string | null;
}): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const id = normalizeCollectionId(input.id);
  if (!id) return { ok: false, status: 404, error: 'collection_not_found' };
  const row = await input.db
    .prepare(`SELECT id, state FROM collections WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id: string; state: string }>();
  if (!row) return { ok: false, status: 404, error: 'collection_not_found' };
  if (row.state === 'expired') return { ok: false, status: 410, error: 'collection_expired' };
  await input.db
    .prepare(`UPDATE collections SET state = 'suspended' WHERE id = ?`)
    .bind(id)
    .run();
  await purgeCollectionStateCache(input.kv, id);
  return { ok: true, status: 200 };
}

/** Reverse a suspension. Restores `open` and purges the cache. */
export async function unsuspendCollection(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
}): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const id = normalizeCollectionId(input.id);
  if (!id) return { ok: false, status: 404, error: 'collection_not_found' };
  const row = await input.db
    .prepare(`SELECT id, state FROM collections WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id: string; state: string }>();
  if (!row) return { ok: false, status: 404, error: 'collection_not_found' };
  await input.db
    .prepare(`UPDATE collections SET state = 'open' WHERE id = ? AND state = 'suspended'`)
    .bind(id)
    .run();
  await purgeCollectionStateCache(input.kv, id);
  return { ok: true, status: 200 };
}

/**
 * TTL purge step (mirror the Drops retention pattern). Deletes collections past
 * their `expires_at` and their submissions. Idempotent: a converged table is a
 * no-op. Returns the number of collections purged.
 */
export async function purgeExpiredCollections(input: {
  db: D1Database;
  now?: Date;
  limit?: number;
}): Promise<{ purged: number; cutoff: string }> {
  const cutoff = (input.now ?? new Date()).toISOString();
  const limit = Math.max(1, Math.min(50_000, Math.floor(input.limit ?? 10_000)));

  const expired = await input.db
    .prepare(`SELECT id FROM collections WHERE expires_at <= ? LIMIT ?`)
    .bind(cutoff, limit)
    .all<{ id: string }>();
  const ids = (expired.results ?? []).map((r) => r.id);
  if (ids.length === 0) return { purged: 0, cutoff };

  const placeholders = ids.map(() => '?').join(',');
  await input.db.batch([
    input.db
      .prepare(`DELETE FROM collection_submissions WHERE collection_id IN (${placeholders})`)
      .bind(...ids),
    input.db.prepare(`DELETE FROM collections WHERE id IN (${placeholders})`).bind(...ids),
  ]);
  return { purged: ids.length, cutoff };
}

// ---------------------------------------------------------------------------
// Shared helpers (mirror drops/service.ts)
// ---------------------------------------------------------------------------

export function clientIp(request: Request): string {
  const real = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-real-ip');
  if (real) return real.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0]?.trim() || '0.0.0.0';
  return '0.0.0.0';
}

export async function hashIp(ip: string): Promise<string> {
  return sha256Hex(textEncoder.encode(ip));
}

export function normalizeCollectionId(input: string): string | null {
  const id = input.trim().toLowerCase();
  return /^col-[a-f0-9]{12}$/.test(id) ? id : null;
}

/**
 * Public-write rate limit by ip-hash (mirrors `checkDropRateLimit`'s query
 * shape: bounded COUNT(*) over a rolling window). The per-collection
 * `max_total` is the real abuse backstop; this caps the firehose per ip.
 */
export async function checkCollectionRateLimit(input: {
  db: D1Database;
  ipHash?: string | null;
  now?: number;
}): Promise<{ ok: true } | { ok: false; reason: string; retryAfterMs: number }> {
  const now = input.now ?? Date.now();
  const hourIso = new Date(now - 60 * 60 * 1000).toISOString();
  const dayIso = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const keyValue = input.ipHash ?? 'unknown';
  const hourLimit = 30;
  const dayLimit = 200;

  const [hour, day] = await Promise.all([
    input.db
      .prepare(`SELECT COUNT(*) AS c FROM collection_submissions WHERE submitter_hash = ? AND created_at >= ?`)
      .bind(keyValue, hourIso)
      .first<{ c: number }>(),
    input.db
      .prepare(`SELECT COUNT(*) AS c FROM collection_submissions WHERE submitter_hash = ? AND created_at >= ?`)
      .bind(keyValue, dayIso)
      .first<{ c: number }>(),
  ]);
  if (Number(hour?.c ?? 0) >= hourLimit) {
    return { ok: false, reason: `Submission rate limit hit (${hourLimit}/hour).`, retryAfterMs: 60 * 60 * 1000 };
  }
  if (Number(day?.c ?? 0) >= dayLimit) {
    return { ok: false, reason: `Submission rate limit hit (${dayLimit}/day).`, retryAfterMs: 24 * 60 * 60 * 1000 };
  }
  return { ok: true };
}

async function loadCollectionRow(db: D1Database, id: string): Promise<CollectionRow | null> {
  const row = await db
    .prepare(
      `SELECT id, owner_user_id, kind, read_token_hash, opens_at, closes_at,
              expires_at, max_per_submitter, max_total, state
       FROM collections WHERE id = ? LIMIT 1`,
    )
    .bind(id)
    .first<CollectionRow>();
  return row ?? null;
}

function computeCollectionState(row: CollectionRow): CollectionStateName {
  if (row.state === 'suspended') return 'suspended';
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return 'expired';
  if (row.state === 'closed') return 'closed';
  return 'open';
}

async function markCollectionExpired(db: D1Database, id: string): Promise<void> {
  await db
    .prepare(`UPDATE collections SET state = 'expired' WHERE id = ? AND state IN ('open', 'closed')`)
    .bind(id)
    .run()
    .catch(() => {});
}

async function countSubmissions(db: D1Database, id: string, submitterHash: string | null): Promise<number> {
  const where = submitterHash ? `collection_id = ? AND submitter_hash = ?` : `collection_id = ?`;
  const binds = submitterHash ? [id, submitterHash] : [id];
  const row = await db
    .prepare(`SELECT COUNT(*) AS c FROM collection_submissions WHERE ${where}`)
    .bind(...binds)
    .first<{ c: number }>();
  return Number(row?.c ?? 0);
}

async function isCollector(
  row: CollectionRow,
  ownerUserId?: string | null,
  readToken?: string | null,
): Promise<boolean> {
  if (ownerUserId && row.owner_user_id && row.owner_user_id === ownerUserId) return true;
  if (readToken && row.read_token_hash) {
    const hash = await sha256Hex(textEncoder.encode(readToken));
    if (timingSafeEqualHex(hash, row.read_token_hash)) return true;
  }
  return false;
}

/** Purge the cached state so the next request re-reads D1 (the real kill switch). */
async function purgeCollectionStateCache(kv: KVNamespace | undefined, id: string): Promise<void> {
  await kv?.delete(`collections:${id}:state`).catch(() => {});
}

function coerceBlob(blob: unknown): string | null {
  if (typeof blob !== 'string') return null;
  if (blob.length === 0) return null;
  return blob;
}

function normalizeExpiry(expiresAt?: string | null): string {
  if (expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return new Date(Date.now() + DEFAULT_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

function clampPositiveInt(value: number | null | undefined, fallback: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return fallback;
  const n = Math.floor(value);
  return n >= 1 ? n : fallback;
}

function mintCollectionId(): string {
  return `col-${randomHex(6)}`;
}

function mintSubmissionId(): string {
  return `csub-${randomHex(12)}`;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}


/** Constant-time hex compare so token checks don't leak via early-exit timing. */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Admin oversight aggregates (W5 — read-only, metadata-ONLY).
//
// The honest zero-knowledge boundary: an admin can see THAT a collection has N
// submissions and what state it is in — they can NEVER read submission content
// from here. Every query below COUNTs `collection_submissions`; none SELECTs
// the `blob` column. The only place that reads a blob is `readCollection`,
// which is gated on owner/read-token (the named-reader path). Keep it that way.
// ---------------------------------------------------------------------------

export interface AdminCollectionStats {
  total: number;
  open: number;
  closed: number;
  expired: number;
  suspended: number;
  /** Sum of submission COUNTs across all collections (metadata, never content). */
  totalSubmissions: number;
  /** Collections created in the last 24h. */
  last24h: number;
}

export interface AdminCollectionRow {
  id: string;
  ownerUserId: string | null;
  kind: string;
  state: string;
  /** Number of submissions — a COUNT, never the encrypted blobs themselves. */
  submissionCount: number;
  expiresAt: string | null;
  createdAt: string | null;
}

const EMPTY_ADMIN_COLLECTION_STATS: AdminCollectionStats = {
  total: 0,
  open: 0,
  closed: 0,
  expired: 0,
  suspended: 0,
  totalSubmissions: 0,
  last24h: 0,
};

/**
 * Totals by state plus a 24h-created count and the aggregate submission COUNT.
 * Content-blind: the only `collection_submissions` reference is a `COUNT(*)`.
 */
export async function adminCollectionStats(input: {
  db: D1Database;
  now?: Date;
}): Promise<AdminCollectionStats> {
  const since24h = new Date((input.now ?? new Date()).getTime() - 24 * 60 * 60 * 1000).toISOString();
  const row = await input.db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN state = 'open' THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN state = 'closed' THEN 1 ELSE 0 END) AS closed,
        SUM(CASE WHEN state = 'expired' THEN 1 ELSE 0 END) AS expired,
        SUM(CASE WHEN state = 'suspended' THEN 1 ELSE 0 END) AS suspended,
        SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS last_24h
       FROM collections`,
    )
    .bind(since24h)
    .first<{
      total: number;
      open: number;
      closed: number;
      expired: number;
      suspended: number;
      last_24h: number;
    }>();

  // Separate COUNT over submissions — metadata only, never the blob.
  const subs = await input.db
    .prepare(`SELECT COUNT(*) AS c FROM collection_submissions`)
    .first<{ c: number }>();

  if (!row) return { ...EMPTY_ADMIN_COLLECTION_STATS, totalSubmissions: Number(subs?.c ?? 0) };

  return {
    total: Number(row.total ?? 0),
    open: Number(row.open ?? 0),
    closed: Number(row.closed ?? 0),
    expired: Number(row.expired ?? 0),
    suspended: Number(row.suspended ?? 0),
    totalSubmissions: Number(subs?.c ?? 0),
    last24h: Number(row.last_24h ?? 0),
  };
}

/**
 * Recent collections with their submission COUNT (LEFT JOIN + GROUP BY, so a
 * zero-submission collection still shows). Selects owner/kind/state/expiry/
 * created-at metadata and `COUNT(s.id)` — it NEVER selects `s.blob`.
 */
export async function adminListCollections(input: {
  db: D1Database;
  limit?: number;
}): Promise<AdminCollectionRow[]> {
  const limit = Math.max(1, Math.min(500, Math.floor(input.limit ?? 100)));
  const result = await input.db
    .prepare(
      `SELECT
        c.id AS id,
        c.owner_user_id AS owner_user_id,
        c.kind AS kind,
        c.state AS state,
        c.expires_at AS expires_at,
        c.created_at AS created_at,
        COUNT(s.id) AS submission_count
       FROM collections c
       LEFT JOIN collection_submissions s ON s.collection_id = c.id
       GROUP BY c.id
       ORDER BY c.created_at DESC
       LIMIT ?`,
    )
    .bind(limit)
    .all<{
      id: string;
      owner_user_id: string | null;
      kind: string;
      state: string;
      expires_at: string | null;
      created_at: string | null;
      submission_count: number;
    }>();

  return (result.results ?? []).map((r) => ({
    id: r.id,
    ownerUserId: r.owner_user_id ?? null,
    kind: r.kind,
    state: r.state,
    submissionCount: Number(r.submission_count ?? 0),
    expiresAt: r.expires_at ?? null,
    createdAt: r.created_at ?? null,
  }));
}
