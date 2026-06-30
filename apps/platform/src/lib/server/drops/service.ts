import type { D1Database, R2Bucket, KVNamespace } from '@cloudflare/workers-types';
import { runLocalToolPolicyScan, runSecurityScan } from '@shippie/analyse';
import { extractZipSafe } from '../deploy/zip-extract';
import { sanitizeZipEntryPath } from '../deploy/zip-extract';
import { viewerForFile, renderFallbackCard, type ViewerCtx } from './viewers/registry';
import { renderLiveDropShell } from './viewers/viewer-shell';
import { purgeDropObjects } from './r2-purge';
import { createCollection, closeCollectionUnchecked } from '$server/collections/service';
import { BLOCKED_DROP_EXTENSIONS } from '$lib/drops/accepted-types';
import { sealedUniversalLoaderHtml } from '$lib/drops/sealed-client';
// Single source of truth for the collect payload shape: the client helper owns
// it (type-only import — no runtime coupling between client + server).
import type { CollectCreatePayload } from '$lib/drops/collect-create';
import { validateFields } from '$lib/drops/collect-fields';
import { sha256Hex } from '$server/crypto/sha256';

export type DropPrivacy = 'shareable' | 'sealed';
export type DropSource = 'api' | 'mcp' | 'cli' | 'web';
export type DropStateName = 'live' | 'expired' | 'deleted' | 'suspended' | 'missing';
export type DropMode = 'preview' | 'live';
export type DropEntryKind =
  | 'html'
  | 'svg'
  | 'image'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'text'
  | 'markdown'
  | 'data'
  | 'archive'
  | 'binary'
  | 'file'
  | 'live-site'
  | 'sealed';

export interface DropFile {
  path: string;
  bytes: Uint8Array;
}

export interface CreateDropInput {
  db: D1Database;
  r2: R2Bucket;
  kv?: KVNamespace;
  files: DropFile[];
  ownerUserId?: string | null;
  ipHash?: string | null;
  source?: DropSource;
  privacy?: DropPrivacy;
  title?: string | null;
  ttlHours?: number;
  publicOrigin: string;
  collect?: CollectCreatePayload;
  dropMode?: DropMode;
  /** When `2`, this is a sealed-from-Shippie v2 Drop: the single file IS the
   *  ciphertext envelope, content is never scanned server-side (it ran in the
   *  browser before sealing), and `meta` carries the non-secret render hints. */
  sealVersion?: 2;
  meta?: SealedV2Meta;
}

export interface CreateDropResult {
  ok: boolean;
  status: number;
  id?: string;
  url?: string;
  deleteToken?: string;
  expiresAt?: string;
  files?: number;
  totalBytes?: number;
  entryPath?: string;
  error?: string;
  reason?: string;
  scan?: Record<string, unknown>;
  retryAfterMs?: number;
  collect?: { collectionId: string; readToken: string; mode: 'feedback' | 'board' };
  dropMode?: DropMode;
  entryKind?: DropEntryKind;
}

export interface DropListRow {
  id: string;
  title: string | null;
  privacy: DropPrivacy;
  source: DropSource;
  state: DropStateName;
  url: string;
  entryPath: string;
  dropMode: DropMode;
  entryKind: DropEntryKind;
  totalBytes: number;
  fileCount: number;
  scanStatus: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  suspendedAt: string | null;
  versionCount: number;
  latestVersion: number;
  activeVersion: number;
}

export interface DropVersionListRow {
  id: string;
  versionNumber: number;
  url: string;
  entryPath: string;
  dropMode: DropMode;
  entryKind: DropEntryKind;
  totalBytes: number;
  fileCount: number;
  createdAt: string;
  active: boolean;
}

export interface DropState {
  state: DropStateName;
  id?: string;
  privacy?: DropPrivacy;
  activeVersionId?: string | null;
  entryPath?: string;
  dropMode?: DropMode;
  entryKind?: DropEntryKind;
  storagePrefix?: string;
  expiresAt?: string;
  deletedAt?: string | null;
  suspensionReason?: string | null;
  /** v2 = sealed-from-Shippie (ciphertext object + client-side render). Legacy = 1. */
  sealVersion?: number;
  /** Non-secret render hint for the v2 loader's OG + format branch. */
  formatGroup?: string | null;
  /** Non-secret MIME for the v2 loader. */
  mime?: string | null;
  /** Drop title (used for the v2 loader <title> + OG). */
  title?: string | null;
}

export interface CreateDropVersionInput {
  db: D1Database;
  r2: R2Bucket;
  kv?: KVNamespace;
  id: string;
  files: DropFile[];
  ownerUserId?: string | null;
  deleteToken?: string | null;
  ipHash?: string | null;
  title?: string | null;
  ttlHours?: number;
  publicOrigin: string;
  sealVersion?: 2;
  meta?: SealedV2Meta;
  dropMode?: DropMode;
}

export interface CreateDropVersionResult extends CreateDropResult {
  version?: number;
  entryPath?: string;
}

export interface RollbackDropVersionInput {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
  versionNumber: number;
  ownerUserId?: string | null;
  deleteToken?: string | null;
  publicOrigin: string;
}

export interface RollbackDropVersionResult extends CreateDropResult {
  version?: number;
  entryPath?: string;
}

const MAX_ANON_BYTES = 25 * 1024 * 1024;
const MAX_AUTHED_BYTES = 50 * 1024 * 1024;
const MAX_ANON_FILES = 100;
const MAX_AUTHED_FILES = 500;
const DEFAULT_ANON_TTL_HOURS = 24;
const DEFAULT_AUTHED_TTL_HOURS = 7 * 24;
// Signed-in drops default to a week but may request much longer — a wedding card
// needs to stay live for months (event date + grace). Cap at ~400 days. Anonymous
// drops stay short-lived. Drops are still ephemeral by design; this is the ceiling,
// not the default.
const MAX_AUTHED_TTL_HOURS = 400 * 24;
const MAX_ANON_TTL_HOURS = 24;

const textEncoder = new TextEncoder();

export async function createDrop(input: CreateDropInput): Promise<CreateDropResult> {
  const started = Date.now();
  // A v2 Drop is sealed-from-Shippie: privacy is always 'sealed' and the single
  // file is opaque ciphertext. Legacy creates default to shareable plaintext,
  // unless it carries the sealed-loader signature, which locks it to sealed.
  const isSealedV2 = input.sealVersion === 2;
  let privacy: DropPrivacy = isSealedV2 ? 'sealed' : (input.privacy ?? 'shareable');

  const normalized = normalizeDropFiles(input.files);
  if (!normalized.ok) {
    return { ok: false, status: 400, error: 'invalid_files', reason: normalized.reason };
  }
  const files = normalized.files;
  if (isSealedV2) {
    // v2: validate the opaque ciphertext envelope only (no content inspection —
    // it ran client-side before sealing). Also enforce the tighter media cap.
    const sealed = validateSealedDropFilesV2(files, input.meta as SealedV2Meta);
    if (!sealed.ok) return { ok: false, status: sealed.status ?? 400, error: 'invalid_sealed_drop', reason: sealed.reason };
  } else {
    // Privacy is inferred from content, never trusted from the caller: a payload
    // carrying the sealed-loader signature is ALWAYS stored and served sealed, so
    // its locked-down CSP can't be silently downgraded to the shareable CSP by
    // omitting or forging the `privacy` field.
    if (privacy !== 'sealed' && hasSealedLoaderSignature(files)) {
      privacy = 'sealed';
    }
    if (privacy === 'sealed') {
      const sealed = validateSealedDropFiles(files);
      if (!sealed.ok) return { ok: false, status: 400, error: 'invalid_sealed_drop', reason: sealed.reason };
    }
  }
  const totalBytes = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  const authed = Boolean(input.ownerUserId);
  const byteLimit = authed ? MAX_AUTHED_BYTES : MAX_ANON_BYTES;
  const fileLimit = authed ? MAX_AUTHED_FILES : MAX_ANON_FILES;
  if (files.length > fileLimit) {
    return { ok: false, status: 413, error: 'too_many_files', reason: `Drop contains ${files.length} files; limit is ${fileLimit}.` };
  }
  if (totalBytes > byteLimit) {
    return { ok: false, status: 413, error: 'drop_too_large', reason: `Drop is ${totalBytes} bytes; limit is ${byteLimit}.` };
  }

  const entryPath = chooseEntryPath(files);
  const classified = classifyDropEntry({
    files,
    entryPath,
    requestedMode: input.dropMode,
    privacy,
    sealedV2: isSealedV2,
  });
  if (!classified.ok) {
    return {
      ok: false,
      status: classified.status,
      error: 'invalid_drop_mode',
      reason: classified.reason,
    };
  }
  const { dropMode, entryKind } = classified;

  const rate = await checkDropRateLimit({
    db: input.db,
    ownerUserId: input.ownerUserId,
    ipHash: input.ipHash,
  });
  if (!rate.ok) {
    return {
      ok: false,
      status: 429,
      error: 'rate_limited',
      reason: rate.reason,
      retryAfterMs: rate.retryAfterMs,
    };
  }

  // v2 sealed Drops are opaque ciphertext — the server can't (and mustn't) scan
  // the content. The proactive safety filter ran client-side (`presealScan`)
  // before encryption, so we record `client-scanned` and skip the server scan.
  let scanStatus = 'passed';
  let scan: Record<string, unknown> = { fileCount: files.length, totalBytes };
  if (isSealedV2) {
    scanStatus = 'client-scanned';
    scan = { mode: 'client-scanned', fileCount: files.length, totalBytes };
  } else {
    const fileMap = new Map(files.map((file) => [file.path, file.bytes]));
    const policy = runLocalToolPolicyScan(fileMap);
    const security = runSecurityScan(fileMap, null);
    scan = scanSummary(policy, security, files.length, totalBytes);
    if (!policy.passed || security.blocks > 0) {
      return {
        ok: false,
        status: 400,
        error: 'scan_blocked',
        reason: 'The Drop was blocked by Shippie safety checks.',
        scan,
      };
    }
  }

  const id = mintDropId();
  const versionId = `${id}_v1`;
  const storagePrefix = `drops/${id}/v1`;
  const contentHash = `sha256:${await sha256Hex(await concatenateForHash(files))}`;
  const deleteToken = `shpd_${randomHex(32)}`;
  const deleteTokenHash = await sha256Hex(textEncoder.encode(deleteToken));
  const ttlHours = clampTtl(input.ttlHours, authed);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();
  const mimeSummary = summarizeMime(files);

  await Promise.all(files.map((file) => (
    input.r2.put(`${storagePrefix}/${file.path}`, file.bytes, {
      httpMetadata: { contentType: contentTypeForPath(file.path) },
      customMetadata: {
        drop_id: id,
        version: '1',
        expires_at: expiresAt,
      },
    })
  )));

  await input.db.batch([
    input.db.prepare(
      `INSERT INTO drops (
        id, artifact_kind, privacy, owner_user_id, source, state, title, entry_path,
        drop_mode, entry_kind, active_version_id, total_bytes, file_count, mime_summary, scan_status,
        scan_summary, delete_token_hash, ip_hash, seal_version, format_group, mime,
        expires_at, created_at, updated_at
      ) VALUES (?, 'drop', ?, ?, ?, 'live', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      privacy,
      input.ownerUserId ?? null,
      input.source ?? 'api',
      input.title ?? titleFromEntry(entryPath),
      entryPath,
      dropMode,
      entryKind,
      versionId,
      totalBytes,
      files.length,
      JSON.stringify(mimeSummary),
      scanStatus,
      JSON.stringify({ ...scan, durationMs: Date.now() - started }),
      deleteTokenHash,
      input.ipHash ?? null,
      isSealedV2 ? 2 : 1,
      isSealedV2 ? (input.meta?.formatGroup ?? null) : null,
      isSealedV2 ? (input.meta?.mime ?? null) : null,
      expiresAt,
      now,
      now,
    ),
    input.db.prepare(
      `INSERT INTO drop_versions (
        id, drop_id, version_number, content_hash, storage_prefix, entry_path,
        drop_mode, entry_kind, total_bytes, file_count, created_at
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(versionId, id, contentHash, storagePrefix, entryPath, dropMode, entryKind, totalBytes, files.length, now),
  ]);

  // A "collecting" Drop binds to a sealed collection: respondents seal to the
  // creator's public key (stored on the drop row); the private key never reaches
  // Shippie. The collection's TTL matches the Drop's so both expire together.
  let collect: CreateDropResult['collect'];
  if (input.collect) {
    // A collection-binding failure must never 500 the whole create — the drop
    // is already written and valuable on its own. On failure we log, leave it
    // as a plain non-collecting drop, and return success WITHOUT `collect`.
    try {
      const collection = await createCollection({
        db: input.db,
        ownerUserId: input.ownerUserId ?? null,
        kind: input.collect.mode,
        expiresAt,
        maxPerSubmitter: input.collect.mode === 'feedback' ? 1 : 5,
        maxTotal: 500,
        // Persist the creator's prompt + structured-reply schema so /f can render
        // them. `fields` is stored as the JSON string of the cleaned CollectField[].
        prompt: input.collect.prompt ?? null,
        fields: input.collect.fields ? JSON.stringify(input.collect.fields) : null,
        replyCta: input.collect.replyCta ?? null,
      });
      await input.db
        .prepare(`UPDATE drops SET collection_id = ?, collector_public_key_b64 = ? WHERE id = ?`)
        .bind(collection.id, input.collect.publicKeyB64, id)
        .run();
      collect = { collectionId: collection.id, readToken: collection.readToken, mode: input.collect.mode };
    } catch (err) {
      console.error(`[drops:createDrop] collection bind failed for ${id}; degrading to a plain drop`, err);
    }
  }

  await input.kv?.put(`drops:${id}:state`, JSON.stringify({
    state: 'live',
    id,
    activeVersionId: versionId,
    storagePrefix,
    entryPath,
    dropMode,
    entryKind,
    privacy,
    expiresAt,
    sealVersion: isSealedV2 ? 2 : 1,
    formatGroup: isSealedV2 ? (input.meta?.formatGroup ?? null) : null,
    mime: isSealedV2 ? (input.meta?.mime ?? null) : null,
    title: input.title ?? titleFromEntry(entryPath),
  }), { expirationTtl: Math.max(60, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000) + 3600) }).catch(() => {});

  return {
    ok: true,
    status: 201,
    id,
    url: dropUrl(input.publicOrigin, id, entryPath),
    deleteToken,
    expiresAt,
    files: files.length,
    totalBytes,
    entryPath,
    collect,
    dropMode,
    entryKind,
  };
}

export async function listUserDrops(input: {
  db: D1Database;
  ownerUserId?: string | null;
  publicOrigin: string;
  limit?: number;
}): Promise<DropListRow[]> {
  if (!input.ownerUserId) return [];
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 60)));
  const result = await input.db.prepare(
    `SELECT
       d.id, d.title, d.privacy, d.source, d.state, d.entry_path, d.total_bytes,
       d.drop_mode, d.entry_kind, d.file_count, d.scan_status, d.expires_at, d.created_at, d.updated_at,
       d.deleted_at, d.suspended_at,
       COUNT(v.id) AS version_count,
       COALESCE(MAX(v.version_number), 0) AS latest_version,
       COALESCE(av.version_number, 0) AS active_version
     FROM drops d
     LEFT JOIN drop_versions v ON v.drop_id = d.id
     LEFT JOIN drop_versions av ON av.id = d.active_version_id
     WHERE d.owner_user_id = ?
       -- Keep recently-deleted drops visible (the "recently deleted" row) but
       -- age out old tombstones so the list doesn't grow without bound.
       AND (d.state != 'deleted' OR d.deleted_at >= datetime('now', '-30 days'))
     GROUP BY d.id
     ORDER BY d.updated_at DESC
     LIMIT ?`,
  ).bind(input.ownerUserId, limit).all<{
    id: string;
    title: string | null;
    privacy: DropPrivacy;
    source: DropSource;
    state: DropStateName;
    entry_path: string;
    drop_mode: DropMode | null;
    entry_kind: DropEntryKind | null;
    total_bytes: number;
    file_count: number;
    scan_status: string;
    expires_at: string;
    created_at: string;
    updated_at: string;
    deleted_at: string | null;
    suspended_at: string | null;
    version_count: number;
    latest_version: number;
    active_version: number;
  }>();

  const rows = result.results ?? [];
  return Promise.all(rows.map(async (row) => {
    const computed = computeState({
      state: row.state,
      id: row.id,
      privacy: row.privacy,
      entryPath: row.entry_path,
      expiresAt: row.expires_at,
      deletedAt: row.deleted_at,
    });
    if (computed.state !== row.state) {
      await writeDropState(input.db, undefined, row.id, computed);
    }
    return {
      id: row.id,
      title: row.title,
      privacy: row.privacy,
      source: row.source,
      state: computed.state,
      url: dropUrl(input.publicOrigin, row.id, row.entry_path),
      entryPath: row.entry_path,
      dropMode: parseDropMode(row.drop_mode) ?? 'preview',
      entryKind: parseEntryKind(row.entry_kind),
      totalBytes: Number(row.total_bytes ?? 0),
      fileCount: Number(row.file_count ?? 0),
      scanStatus: row.scan_status,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      suspendedAt: row.suspended_at,
      versionCount: Number(row.version_count ?? 0),
      latestVersion: Number(row.latest_version ?? 0),
      activeVersion: Number(row.active_version ?? 0),
    };
  }));
}

export async function listDropVersions(input: {
  db: D1Database;
  id: string;
  ownerUserId?: string | null;
  deleteToken?: string | null;
  publicOrigin: string;
}): Promise<{ ok: true; versions: DropVersionListRow[] } | { ok: false; status: number; error: string }> {
  const auth = await loadAuthorizedDrop(input);
  if (!auth.ok) return auth;

  const result = await input.db.prepare(
    `SELECT id, version_number, entry_path, drop_mode, entry_kind, total_bytes, file_count, created_at
     FROM drop_versions
     WHERE drop_id = ?
     ORDER BY version_number DESC`,
  ).bind(auth.row.id).all<{
    id: string;
    version_number: number;
    entry_path: string;
    drop_mode: DropMode | null;
    entry_kind: DropEntryKind | null;
    total_bytes: number;
    file_count: number;
    created_at: string;
  }>();

  return {
    ok: true,
    versions: (result.results ?? []).map((row) => ({
      id: row.id,
      versionNumber: Number(row.version_number ?? 0),
      url: dropUrl(input.publicOrigin, auth.row.id, row.entry_path),
      entryPath: row.entry_path,
      dropMode: parseDropMode(row.drop_mode) ?? 'preview',
      entryKind: parseEntryKind(row.entry_kind),
      totalBytes: Number(row.total_bytes ?? 0),
      fileCount: Number(row.file_count ?? 0),
      createdAt: row.created_at,
      active: row.id === auth.row.active_version_id,
    })),
  };
}

export async function createDropVersion(input: CreateDropVersionInput): Promise<CreateDropVersionResult> {
  const started = Date.now();
  const auth = await loadAuthorizedDrop(input);
  if (!auth.ok) return { ok: false, status: auth.status, error: auth.error };
  const row = auth.row;
  const state = computeState({ state: row.state, id: row.id, expiresAt: row.expires_at, deletedAt: row.deleted_at });
  if (state.state === 'expired') {
    await writeDropState(input.db, input.kv, row.id, state);
    return { ok: false, status: 410, error: 'drop_expired', reason: 'This Drop has expired.' };
  }
  if (state.state === 'deleted') return { ok: false, status: 410, error: 'drop_deleted', reason: 'This Drop has been deleted.' };
  if (state.state === 'suspended') return { ok: false, status: 451, error: 'drop_suspended', reason: 'This Drop is suspended.' };

  const authed = Boolean(row.owner_user_id || input.ownerUserId);
  const isSealedV2 = input.sealVersion === 2;
  const normalized = normalizeDropFiles(input.files);
  if (!normalized.ok) {
    return { ok: false, status: 400, error: 'invalid_files', reason: normalized.reason };
  }
  const files = normalized.files;
  if (isSealedV2) {
    const sealed = validateSealedDropFilesV2(files, input.meta as SealedV2Meta);
    if (!sealed.ok) return { ok: false, status: sealed.status ?? 400, error: 'invalid_sealed_drop', reason: sealed.reason };
  } else if (row.privacy === 'sealed') {
    const sealed = validateSealedDropFiles(files);
    if (!sealed.ok) return { ok: false, status: 400, error: 'invalid_sealed_drop', reason: sealed.reason };
  }
  const totalBytes = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  const byteLimit = authed ? MAX_AUTHED_BYTES : MAX_ANON_BYTES;
  const fileLimit = authed ? MAX_AUTHED_FILES : MAX_ANON_FILES;
  if (files.length > fileLimit) {
    return { ok: false, status: 413, error: 'too_many_files', reason: `Drop contains ${files.length} files; limit is ${fileLimit}.` };
  }
  if (totalBytes > byteLimit) {
    return { ok: false, status: 413, error: 'drop_too_large', reason: `Drop is ${totalBytes} bytes; limit is ${byteLimit}.` };
  }
  const entryPath = chooseEntryPath(files);
  const classified = classifyDropEntry({
    files,
    entryPath,
    requestedMode: input.dropMode,
    privacy: row.privacy,
    sealedV2: isSealedV2,
  });
  if (!classified.ok) {
    return {
      ok: false,
      status: classified.status,
      error: 'invalid_drop_mode',
      reason: classified.reason,
    };
  }
  const { dropMode, entryKind } = classified;

  const rate = await checkDropRateLimit({
    db: input.db,
    ownerUserId: row.owner_user_id ?? input.ownerUserId,
    ipHash: row.ip_hash ?? input.ipHash,
  });
  if (!rate.ok) {
    return {
      ok: false,
      status: 429,
      error: 'rate_limited',
      reason: rate.reason,
      retryAfterMs: rate.retryAfterMs,
    };
  }

  let scanStatus = 'passed';
  let scan: Record<string, unknown> = { fileCount: files.length, totalBytes };
  if (isSealedV2) {
    scanStatus = 'client-scanned';
    scan = { mode: 'client-scanned', fileCount: files.length, totalBytes };
  } else {
    const fileMap = new Map(files.map((file) => [file.path, file.bytes]));
    const policy = runLocalToolPolicyScan(fileMap);
    const security = runSecurityScan(fileMap, null);
    scan = scanSummary(policy, security, files.length, totalBytes);
    if (!policy.passed || security.blocks > 0) {
      return {
        ok: false,
        status: 400,
        error: 'scan_blocked',
        reason: 'The Drop was blocked by Shippie safety checks.',
        scan,
      };
    }
  }

  const next = await input.db.prepare(
    `SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version
     FROM drop_versions
     WHERE drop_id = ?`,
  ).bind(row.id).first<{ next_version: number }>();
  const version = Math.max(2, Number(next?.next_version ?? 2));
  const versionId = `${row.id}_v${version}`;
  const storagePrefix = `drops/${row.id}/v${version}`;
  const contentHash = `sha256:${await sha256Hex(await concatenateForHash(files))}`;
  const ttlHours = clampTtl(input.ttlHours, authed);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();
  const mimeSummary = summarizeMime(files);

  await Promise.all(files.map((file) => (
    input.r2.put(`${storagePrefix}/${file.path}`, file.bytes, {
      httpMetadata: { contentType: contentTypeForPath(file.path) },
      customMetadata: {
        drop_id: row.id,
        version: String(version),
        expires_at: expiresAt,
      },
    })
  )));

  await input.db.batch([
    input.db.prepare(
      `INSERT INTO drop_versions (
        id, drop_id, version_number, content_hash, storage_prefix, entry_path,
        drop_mode, entry_kind, total_bytes, file_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(versionId, row.id, version, contentHash, storagePrefix, entryPath, dropMode, entryKind, totalBytes, files.length, now),
    input.db.prepare(
      `UPDATE drops
       SET state = 'live',
           title = COALESCE(?, title),
           entry_path = ?,
           drop_mode = ?,
           entry_kind = ?,
           active_version_id = ?,
           total_bytes = ?,
           file_count = ?,
           mime_summary = ?,
           scan_status = ?,
           scan_summary = ?,
           seal_version = COALESCE(?, seal_version),
           format_group = COALESCE(?, format_group),
           mime = COALESCE(?, mime),
           expires_at = ?,
           deleted_at = NULL,
           updated_at = ?
       WHERE id = ?`,
    ).bind(
      input.title?.trim() || null,
      entryPath,
      dropMode,
      entryKind,
      versionId,
      totalBytes,
      files.length,
      JSON.stringify(mimeSummary),
      scanStatus,
      JSON.stringify({ ...scan, durationMs: Date.now() - started }),
      isSealedV2 ? 2 : null,
      isSealedV2 ? (input.meta?.formatGroup ?? null) : null,
      isSealedV2 ? (input.meta?.mime ?? null) : null,
      expiresAt,
      now,
      row.id,
    ),
  ]);

  // A collecting Drop bound its collection to the drop's ORIGINAL expiry. A new
  // version pushes the drop's expiry forward, so extend the bound collection too
  // — otherwise the Drop stays live but its /f respond form 410s as expired.
  if (row.collection_id) {
    await input.db
      .prepare(`UPDATE collections SET expires_at = ? WHERE id = ?`)
      .bind(expiresAt, row.collection_id)
      .run()
      .catch(() => {});
  }

  await input.kv?.put(`drops:${row.id}:state`, JSON.stringify({
    state: 'live',
    id: row.id,
    activeVersionId: versionId,
    storagePrefix,
    entryPath,
    dropMode,
    entryKind,
    privacy: row.privacy,
    expiresAt,
    ...(isSealedV2
      ? { sealVersion: 2, formatGroup: input.meta?.formatGroup ?? null, mime: input.meta?.mime ?? null }
      : {}),
  }), { expirationTtl: Math.max(60, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000) + 3600) }).catch(() => {});

  return {
    ok: true,
    status: 201,
    id: row.id,
    url: dropUrl(input.publicOrigin, row.id, entryPath),
    expiresAt,
    files: files.length,
    totalBytes,
    version,
    entryPath,
    dropMode,
    entryKind,
  };
}

export async function rollbackDropVersion(input: RollbackDropVersionInput): Promise<RollbackDropVersionResult> {
  const versionNumber = Math.floor(Number(input.versionNumber));
  if (!Number.isFinite(versionNumber) || versionNumber < 1) {
    return { ok: false, status: 400, error: 'invalid_version', reason: 'Choose a valid Drop version.' };
  }

  const auth = await loadAuthorizedDrop(input);
  if (!auth.ok) return { ok: false, status: auth.status, error: auth.error };
  const row = auth.row;
  const state = computeState({ state: row.state, id: row.id, expiresAt: row.expires_at, deletedAt: row.deleted_at });
  if (state.state === 'expired') {
    await writeDropState(input.db, input.kv, row.id, state);
    return { ok: false, status: 410, error: 'drop_expired', reason: 'This Drop has expired.' };
  }
  if (state.state === 'deleted') return { ok: false, status: 410, error: 'drop_deleted', reason: 'This Drop has been deleted.' };
  if (state.state === 'suspended') return { ok: false, status: 451, error: 'drop_suspended', reason: 'This Drop is suspended.' };

  const version = await input.db.prepare(
    `SELECT id, version_number, storage_prefix, entry_path, drop_mode, entry_kind, total_bytes, file_count, created_at
     FROM drop_versions
     WHERE drop_id = ? AND version_number = ?
     LIMIT 1`,
  ).bind(row.id, versionNumber).first<{
    id: string;
    version_number: number;
    storage_prefix: string;
    entry_path: string;
    drop_mode: DropMode | null;
    entry_kind: DropEntryKind | null;
    total_bytes: number;
    file_count: number;
    created_at: string;
  }>();
  if (!version) return { ok: false, status: 404, error: 'drop_version_not_found', reason: 'That Drop version was not found.' };

  const now = new Date().toISOString();
  await input.db.prepare(
    `UPDATE drops
     SET state = 'live',
         entry_path = ?,
         drop_mode = ?,
         entry_kind = ?,
         active_version_id = ?,
         total_bytes = ?,
         file_count = ?,
         deleted_at = NULL,
         updated_at = ?
     WHERE id = ?`,
  ).bind(
    version.entry_path,
    parseDropMode(version.drop_mode) ?? 'preview',
    parseEntryKind(version.entry_kind),
    version.id,
    Number(version.total_bytes ?? 0),
    Number(version.file_count ?? 0),
    now,
    row.id,
  ).run();

  await input.kv?.put(`drops:${row.id}:state`, JSON.stringify({
    state: 'live',
    id: row.id,
    activeVersionId: version.id,
    storagePrefix: version.storage_prefix,
    entryPath: version.entry_path,
    dropMode: parseDropMode(version.drop_mode) ?? 'preview',
    entryKind: parseEntryKind(version.entry_kind),
    privacy: row.privacy,
    expiresAt: row.expires_at,
  }), { expirationTtl: ttlForExpiry(row.expires_at) }).catch(() => {});

  return {
    ok: true,
    status: 200,
    id: row.id,
    url: dropUrl(input.publicOrigin, row.id, version.entry_path),
    expiresAt: row.expires_at,
    files: Number(version.file_count ?? 0),
    totalBytes: Number(version.total_bytes ?? 0),
    version: Number(version.version_number ?? versionNumber),
    entryPath: version.entry_path,
    dropMode: parseDropMode(version.drop_mode) ?? 'preview',
    entryKind: parseEntryKind(version.entry_kind),
  };
}

export async function loadDropState(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
}): Promise<DropState> {
  const id = normalizeDropId(input.id);
  if (!id) return { state: 'missing' };

  const cached = await input.kv?.get(`drops:${id}:state`).catch(() => null);
  if (cached) {
    try {
      const state = JSON.parse(cached) as DropState;
      const computed = computeState(state);
      if (computed.state !== state.state) {
        await writeDropState(input.db, input.kv, id, computed);
      }
      return computed;
    } catch {
      // Fall through to D1.
    }
  }

  const row = await input.db.prepare(
    `SELECT
       d.id, d.privacy, d.state, d.active_version_id, d.entry_path, d.expires_at,
       d.deleted_at, d.suspension_reason, d.drop_mode, d.entry_kind, d.seal_version, d.format_group, d.mime,
       d.title, v.storage_prefix
     FROM drops d
     LEFT JOIN drop_versions v ON v.id = d.active_version_id
     WHERE d.id = ?
     LIMIT 1`,
  ).bind(id).first<{
    id: string;
    privacy: DropPrivacy;
    state: string;
    active_version_id: string | null;
    entry_path: string;
    expires_at: string;
    deleted_at: string | null;
    suspension_reason: string | null;
    drop_mode: DropMode | null;
    entry_kind: DropEntryKind | null;
    seal_version: number | null;
    format_group: string | null;
    mime: string | null;
    title: string | null;
    storage_prefix: string | null;
  }>();

  if (!row) return { state: 'missing' };
  const state = computeState({
    state: row.state as DropStateName,
    id: row.id,
    privacy: row.privacy,
    activeVersionId: row.active_version_id,
    entryPath: row.entry_path,
    dropMode: parseDropMode(row.drop_mode) ?? 'preview',
    entryKind: parseEntryKind(row.entry_kind),
    storagePrefix: row.storage_prefix ?? undefined,
    expiresAt: row.expires_at,
    deletedAt: row.deleted_at,
    suspensionReason: row.suspension_reason,
    sealVersion: Number(row.seal_version ?? 1),
    formatGroup: row.format_group,
    mime: row.mime,
    title: row.title,
  });
  if (state.state !== row.state) {
    await writeDropState(input.db, input.kv, id, state);
  } else {
    await input.kv?.put(`drops:${id}:state`, JSON.stringify(state), { expirationTtl: 300 }).catch(() => {});
  }
  return state;
}

export async function serveDrop(input: {
  db: D1Database;
  r2: R2Bucket;
  kv?: KVNamespace;
  id: string;
  request: Request;
}): Promise<Response> {
  const state = await loadDropState({ db: input.db, kv: input.kv, id: input.id });
  if (state.state === 'missing') return plain('Drop not found', 404);
  if (state.state === 'expired') return gone('This Drop has expired.');
  if (state.state === 'deleted') return gone('This Drop has been deleted.');
  if (state.state === 'suspended') return plain('This Drop is unavailable.', 451);
  if (!state.storagePrefix) return plain('Drop version missing', 404);

  const url = new URL(input.request.url);
  const wantsRaw = url.searchParams.get('raw') === '1';
  const wantsPreview = url.searchParams.get('preview') === '1';
  const entryPath = state.entryPath ?? 'index.html';
  let path = url.pathname;
  path = path.replace(/^\/d\/[^/]+/, '') || '/';
  path = path.replace(/^\/drp-[a-f0-9]{12}/, '') || '/';

  // v2 sealed-from-Shippie branch (BEFORE the shareable universal-viewer). The
  // server only ever holds the ciphertext envelope; nothing here can read
  // plaintext. Two responses:
  //   - `__ciphertext`  -> the stored envelope object as application/json
  //   - the entry req    -> the loader shell (sealedUniversalLoaderHtml) which
  //                         fetches `./__ciphertext`, reads `#key`, decrypts and
  //                         renders by format inside a sandbox.
  // Both share-URL shapes resolve here: the canonical `/<id>/<entry>` (the
  // `/<id>` prefix was stripped above) and the bare `<id>.drops.shippie.app/`
  // subdomain (no prefix). The loader's relative `fetch('./__ciphertext')`
  // lands on `/__ciphertext` after the same strip.
  if (state.sealVersion === 2) {
    if (path === '/__ciphertext') {
      const envelope = await input.r2.get(`${state.storagePrefix}/${SEALED_V2_ENVELOPE_PATH}`);
      if (!envelope) return plain('Not found', 404);
      return new Response(envelope.body as unknown as BodyInit, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'cdn-cache-control': 'no-store',
          'cloudflare-cdn-cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'x-shippie-drop': state.id ?? input.id,
        },
      });
    }
    const isV2Entry = path === '/' || path === `/${entryPath}`;
    if (isV2Entry && !wantsRaw) {
      const formatGroup = state.formatGroup ?? 'File';
      // Collect-on-content: if this v2 sealed drop is bound to a FEEDBACK
      // collection, the loader surfaces a "Reply →" LINK to /f/<id> (which does
      // all the sealing). JOIN collections for the authoritative `kind` + the
      // creator prompt. The v2 branch returns before the shareable-path JOIN, so
      // this is its own lookup. Board collections are excluded (own /b flow).
      const collectRow = await input.db
        .prepare(
          `SELECT d.collection_id AS collection_id, c.kind AS kind, c.prompt AS prompt, c.reply_cta AS reply_cta
           FROM drops d LEFT JOIN collections c ON c.id = d.collection_id
           WHERE d.id = ? LIMIT 1`,
        )
        .bind(state.id ?? input.id)
        .first<{ collection_id: string | null; kind: string | null; prompt: string | null; reply_cta: string | null }>()
        .catch(() => null);
      const collecting =
        collectRow?.collection_id && collectRow.kind === 'feedback'
          ? { mode: 'feedback', prompt: collectRow.prompt ?? null, cta: collectRow.reply_cta ?? null }
          : undefined;
      // Name the client-side download/viewer from the creator-set title when
      // present, then repair the extension from the non-secret MIME hint. The
      // URL itself is the viewer root; sealed.json is never the human-facing link.
      const downloadName = sealedViewerFileName(state.title, state.mime);
      const loaderHtml = sealedUniversalLoaderHtml({
        id: state.id ?? input.id,
        mime: state.mime ?? 'application/octet-stream',
        formatGroup,
        name: downloadName,
        title: state.title ?? titleFromEntry(entryPath),
        expiresAt: state.expiresAt ?? '',
        apexOrigin: collectPageOrigin(input.request.url),
        collecting,
      });
      const shell = injectSealedOgTags(loaderHtml, {
        title: state.title ?? 'A Drop',
        formatGroup,
        expiresAt: state.expiresAt ?? '',
      });
      return new Response(shell, {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': sealedLoaderCsp(),
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
          'cdn-cache-control': 'no-store',
          'cloudflare-cdn-cache-control': 'no-store',
          'x-shippie-drop': state.id ?? input.id,
        },
      });
    }
    // ?raw=1 on a v2 entry falls through to stream the envelope object below.
    if (path === '/') path = `/${SEALED_V2_ENVELOPE_PATH}`;
  }

  // The share-link points at the entry (either bare root, or the canonical
  // `/<id>/<entryPath>`). The viewer fires for that entry request only — sub-asset
  // fetches and ?raw=1 always serve raw.
  const isEntryRequest = path === '/' || path === `/${entryPath}`;
  if (path === '/') path = `/${entryPath}`;
  const safe = sanitizeZipEntryPath(path.replace(/^\/+/, ''));
  if (!safe.ok) return plain('Not found', 404);

  let obj = await input.r2.get(`${state.storagePrefix}/${safe.path}`);
  if (!obj && !safe.path.includes('.')) {
    obj = await input.r2.get(`${state.storagePrefix}/${safe.path}/index.html`);
  }
  if (!obj) return plain('Not found', 404);
  const contentType = obj.httpMetadata?.contentType ?? contentTypeForPath(safe.path);
  const isHtml = contentType.startsWith('text/html');
  const isSvg = contentType.startsWith('image/svg+xml');

  if (isEntryRequest && !wantsRaw && state.dropMode === 'live' && state.privacy !== 'sealed') {
    const rawUrl = `${url.pathname}${url.search ? `${url.search}&` : '?'}raw=1&live=1`;
    const fileName = safe.path.split('/').pop() || safe.path;
    const shell = renderLiveDropShell({
      title: state.title ?? titleFromEntry(entryPath),
      rawUrl,
      fileName,
      dropId: state.id ?? input.id,
      apexOrigin: collectPageOrigin(input.request.url),
    });
    return new Response(shell, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': liveDropShellCsp(),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        'cdn-cache-control': 'no-store',
        'cloudflare-cdn-cache-control': 'no-store',
        'x-shippie-drop': state.id ?? input.id,
      },
    });
  }

  // Universal viewer (W-V): at the share-link ROOT, for a shareable previewable
  // entry, and only when NOT an explicit ?raw=1 request, wrap the artefact in a
  // purpose-built viewer. The viewer is a SEPARATE generated response — it never
  // mutates the stored file; ?raw=1 + the viewer's own download link return the
  // exact bytes. HTML now opens in a Shippie shell with a sandboxed iframe; SVG
  // renders via <img> so scripts are inert. Sealed v1 drops still serve their
  // zero-knowledge loader as-is, because rewriting would break its contract.
  // Types the browser renders well inline (pdf/txt/video/plain) fall through to
  // inline; true binaries get the download card.
  if (isEntryRequest && !wantsRaw && state.privacy !== 'sealed') {
    const rawUrl = `${url.pathname}${url.search ? `${url.search}&` : '?'}raw=1`;
    // Directory of the current URL, so relative links (e.g. markdown images) resolve.
    const baseHref = url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1) || '/';
    const fileName = safe.path.split('/').pop() || safe.path;
    // Collect-on-content: if this drop is bound to a FEEDBACK collection, append
    // an on-brand CTA to the Shippie viewer chrome linking to /f/<id> (which does
    // all the sealing). JOIN collections for the authoritative `kind`. This only
    // ever touches the branded VIEWER wrapper — the user artefact stays behind
    // the explicit raw URL, so sealed-CSP / artefact integrity hold.
    const collectRow = await input.db
      .prepare(
        `SELECT d.collection_id AS collection_id, d.title AS title, c.kind AS kind
         FROM drops d LEFT JOIN collections c ON c.id = d.collection_id
         WHERE d.id = ? LIMIT 1`,
      )
      .bind(state.id ?? input.id)
      .first<{ collection_id: string | null; title: string | null; kind: string | null }>()
      .catch(() => null);
    const footerHtml = collectRow?.collection_id
      ? collectFooterHtml({
          origin: collectPageOrigin(input.request.url),
          dropId: state.id ?? input.id,
          kind: collectRow.kind,
          prompt: collectRow.title,
        })
      : '';
    const ctx: ViewerCtx = {
      assetUrl: rawUrl,
      rawUrl,
      fileName,
      sizeBytes: obj.size ?? 0,
      baseHref,
      footerHtml: footerHtml || undefined,
    };
    const viewer = viewerForFile(fileName);
    const viewerHtml = viewer ? viewer(ctx) : (contentType.startsWith('application/octet-stream') ? renderFallbackCard(ctx) : null);
    if (viewerHtml) {
      return new Response(viewerHtml, {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': shareableDropCsp(),
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
          'cdn-cache-control': 'no-store',
          'cloudflare-cdn-cache-control': 'no-store',
          'x-shippie-drop': state.id ?? input.id,
        },
      });
    }
  }

  const headers = new Headers({
    'content-type': contentType,
    'cache-control': 'no-store',
    'cdn-cache-control': 'no-store',
    'cloudflare-cdn-cache-control': 'no-store',
    // nosniff on every asset response closes polyglot attacks (an HTML payload
    // named .png can't be coerced into executing).
    'x-content-type-options': 'nosniff',
    'x-shippie-drop': state.id ?? input.id,
  });
  if (isHtml || isSvg) {
    headers.set(
      'content-security-policy',
      state.privacy === 'sealed'
        ? sealedDropCsp()
        : isHtml && state.dropMode === 'live' && wantsRaw
          ? liveDropRuntimeCsp()
        : isHtml && wantsPreview
          ? shareableHtmlPreviewCsp()
          : shareableDropCsp(),
    );
  }
  return new Response(obj.body as unknown as BodyInit, { status: 200, headers });
}

export async function deleteDrop(input: {
  db: D1Database;
  kv?: KVNamespace;
  r2?: R2Bucket;
  id: string;
  ownerUserId?: string | null;
  deleteToken?: string | null;
}): Promise<{ ok: true; status: 200 | 204 } | { ok: false; status: number; error: string }> {
  const id = normalizeDropId(input.id);
  if (!id) return { ok: false, status: 404, error: 'drop_not_found' };

  const row = await input.db.prepare(
    `SELECT id, owner_user_id, delete_token_hash, state, collection_id FROM drops WHERE id = ? LIMIT 1`,
  ).bind(id).first<{
    id: string;
    owner_user_id: string | null;
    delete_token_hash: string | null;
    state: string;
    collection_id: string | null;
  }>();
  if (!row) return { ok: false, status: 404, error: 'drop_not_found' };
  if (row.state === 'deleted') return { ok: true, status: 204 };

  let allowed = Boolean(input.ownerUserId && row.owner_user_id === input.ownerUserId);
  if (!allowed && input.deleteToken && row.delete_token_hash) {
    allowed = await sha256Hex(textEncoder.encode(input.deleteToken)) === row.delete_token_hash;
  }
  if (!allowed) return { ok: false, status: 403, error: 'forbidden' };

  const now = new Date().toISOString();
  await input.db.prepare(
    `UPDATE drops SET state = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?`,
  ).bind(now, now, id).run();
  // Free the underlying R2 objects when a bucket is available (user-initiated
  // delete should reclaim storage immediately, not wait for the hourly cron).
  if (input.r2) {
    await purgeDropObjects({ r2: input.r2, db: input.db, dropId: id }).catch(() => 0);
  }
  // Cascade: a collecting Drop's bound collection is closed so it rejects new
  // writes. Ciphertext stays readable by the owner. The drop-level delete authz
  // above already proved the caller controls this resource, so we close via the
  // authz-free path — re-checking collection ownership would 401 for an
  // ANONYMOUS drop (owner_user_id null) and leave the collection open forever.
  if (row.collection_id) {
    await closeCollectionUnchecked({
      db: input.db,
      kv: input.kv,
      id: row.collection_id,
    }).catch(() => undefined);
  }
  // Purge (not rewrite) the cache so the next request reads the deleted state from D1.
  await purgeDropStateCache(input.kv, id);
  return { ok: true, status: 200 };
}

/**
 * Extend a Drop's lifespan before it expires. Authz mirrors deleteDrop exactly:
 * the owner's signed-in session OR a matching delete-token authorizes; anyone
 * else gets 403. The new expiry is `now + clampTtl(ttlHours, authed)` so anon
 * (token-authed) extends are still capped at MAX_ANON_TTL_HOURS, and the KV
 * state cache is purged so the next serve reads the fresh expiry from D1.
 */
export async function extendDrop(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
  ownerUserId?: string | null;
  deleteToken?: string | null;
  ttlHours: number;
}): Promise<{ ok: true; status: 200; expiresAt: string } | { ok: false; status: number; error: string }> {
  const id = normalizeDropId(input.id);
  if (!id) return { ok: false, status: 404, error: 'drop_not_found' };

  const row = await input.db.prepare(
    `SELECT id, owner_user_id, delete_token_hash, state, collection_id FROM drops WHERE id = ? LIMIT 1`,
  ).bind(id).first<{
    id: string;
    owner_user_id: string | null;
    delete_token_hash: string | null;
    state: string;
    collection_id: string | null;
  }>();
  if (!row) return { ok: false, status: 404, error: 'drop_not_found' };

  // A `deleted` row has had its R2 content physically purged by the cron — bumping
  // expires_at would revive a contentless, broken Drop. A `suspended` row is a
  // moderation kill switch; extending it would fight the takedown. Refuse both
  // (mirrors deleteDrop/suspendDrop's deleted early-returns). A logically-expired
  // but not-yet-purged drop is still `state='live'` here and stays extendable —
  // that's the legitimate use case.
  if (row.state === 'deleted') return { ok: false, status: 410, error: 'drop_deleted' };
  if (row.state === 'suspended') return { ok: false, status: 409, error: 'drop_suspended' };

  // Authz EXACTLY like deleteDrop: owner session OR a matching delete-token.
  let allowed = Boolean(input.ownerUserId && row.owner_user_id === input.ownerUserId);
  if (!allowed && input.deleteToken && row.delete_token_hash) {
    allowed = await sha256Hex(textEncoder.encode(input.deleteToken)) === row.delete_token_hash;
  }
  if (!allowed) return { ok: false, status: 403, error: 'forbidden' };

  // An owner extends with the authed ceiling; a token-only caller (anonymous
  // drop) is clamped to the anon ceiling, same as the create path.
  const authed = Boolean(input.ownerUserId && row.owner_user_id === input.ownerUserId);
  const ttlHours = clampTtl(input.ttlHours, authed);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();
  await input.db.prepare(
    `UPDATE drops SET expires_at = ?, updated_at = ? WHERE id = ?`,
  ).bind(expiresAt, now, id).run();

  // Keep a bound collection's window in lock-step with the Drop (same as
  // createDropVersion) — otherwise extending the Drop leaves its /f respond form
  // 410'ing as expired while the Drop itself is live.
  if (row.collection_id) {
    await input.db
      .prepare(`UPDATE collections SET expires_at = ? WHERE id = ?`)
      .bind(expiresAt, row.collection_id)
      .run()
      .catch(() => {});
  }

  // Purge (not rewrite) the cache so the next request reads the new expiry from D1.
  await purgeDropStateCache(input.kv, id);
  return { ok: true, status: 200, expiresAt };
}

/**
 * Suspend a Drop (moderation kill switch). Writes the suspended state to D1 and
 * purges the KV cache so serving returns 451 on the very next request — no stale
 * `live` cache window. Used by admin moderation and automated takedown.
 */
export async function suspendDrop(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
  reason?: string | null;
}): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const id = normalizeDropId(input.id);
  if (!id) return { ok: false, status: 404, error: 'drop_not_found' };
  const row = await input.db
    .prepare(`SELECT id, state FROM drops WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id: string; state: string }>();
  if (!row) return { ok: false, status: 404, error: 'drop_not_found' };
  if (row.state === 'deleted') return { ok: false, status: 410, error: 'drop_deleted' };
  const now = new Date().toISOString();
  await input.db
    .prepare(
      `UPDATE drops SET state = 'suspended', suspended_at = ?, suspension_reason = ?, updated_at = ? WHERE id = ?`,
    )
    .bind(now, input.reason ?? 'policy', now, id)
    .run();
  await purgeDropStateCache(input.kv, id);
  return { ok: true, status: 200 };
}

/** Reverse a suspension. Restores `live` (expiry is recomputed on next load) and purges cache. */
export async function unsuspendDrop(input: {
  db: D1Database;
  kv?: KVNamespace;
  id: string;
}): Promise<{ ok: true; status: 200 } | { ok: false; status: number; error: string }> {
  const id = normalizeDropId(input.id);
  if (!id) return { ok: false, status: 404, error: 'drop_not_found' };
  const row = await input.db
    .prepare(`SELECT id, state FROM drops WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<{ id: string; state: string }>();
  if (!row) return { ok: false, status: 404, error: 'drop_not_found' };
  if (row.state === 'deleted') return { ok: false, status: 410, error: 'drop_deleted' };
  const now = new Date().toISOString();
  await input.db
    .prepare(
      `UPDATE drops SET state = 'live', suspended_at = NULL, suspension_reason = NULL, updated_at = ? WHERE id = ? AND state = 'suspended'`,
    )
    .bind(now, id)
    .run();
  await purgeDropStateCache(input.kv, id);
  return { ok: true, status: 200 };
}

export function dropUrl(publicOrigin: string, id: string, _entryPath = 'index.html'): string {
  let origin: URL;
  try {
    origin = new URL(publicOrigin);
  } catch {
    origin = new URL('https://shippie.app');
  }
  if (origin.hostname === 'shippie.app' || origin.hostname.endsWith('.shippie.app')) {
    return `${origin.protocol}//drops.shippie.app/${encodeURIComponent(id)}/`;
  }
  return `${origin.origin}/d/${encodeURIComponent(id)}/`;
}

function sealedViewerFileName(title: string | null | undefined, mime: string | null | undefined): string {
  const cleaned = (title ?? '')
    .trim()
    .replace(/[^\w.\- ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const base = cleaned || 'drop';
  if (/\.[a-z0-9]{1,8}$/i.test(base)) return base;
  const ext = extensionForMime(mime);
  return ext ? `${base}${ext}` : base;
}

function extensionForMime(mime: string | null | undefined): string {
  const type = (mime ?? '').toLowerCase().split(';')[0]?.trim();
  switch (type) {
    case 'image/png':
      return '.png';
    case 'image/jpeg':
      return '.jpg';
    case 'image/gif':
      return '.gif';
    case 'image/webp':
      return '.webp';
    case 'image/avif':
      return '.avif';
    case 'image/svg+xml':
      return '.svg';
    case 'application/pdf':
      return '.pdf';
    case 'text/html':
      return '.html';
    case 'text/plain':
      return '.txt';
    case 'text/markdown':
      return '.md';
    case 'application/json':
      return '.json';
    case 'text/csv':
      return '.csv';
    case 'audio/mpeg':
      return '.mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return '.wav';
    case 'audio/ogg':
      return '.ogg';
    case 'video/mp4':
      return '.mp4';
    case 'video/webm':
      return '.webm';
    default:
      return '';
  }
}

/**
 * The MAIN-domain origin that hosts the standalone /f and /b collect pages.
 * Drops are served from `drops.shippie.app` / `<id>.drops.shippie.app`; the
 * collect pages live on the apex `shippie.app`. In dev/preview (non-shippie
 * hosts) we keep the request origin so local links resolve.
 */
export function collectPageOrigin(requestUrl: string): string {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return 'https://shippie.app';
  }
  if (url.hostname === 'shippie.app' || url.hostname.endsWith('.shippie.app')) {
    return `${url.protocol}//shippie.app`;
  }
  return url.origin;
}

/**
 * The collect-on-content CTA appended INSIDE the Shippie viewer footer chrome
 * for a feedback-collecting drop. A plain on-brand LINK to the standalone
 * /f/<id> page (which performs all the ECIES sealing) — NO inline crypto, NO
 * public key, NO CSP change. Returns '' for non-feedback / non-collecting drops.
 */
export function collectFooterHtml(input: {
  origin: string;
  dropId: string;
  kind: string | null;
  prompt?: string | null;
}): string {
  if (input.kind !== 'feedback') return '';
  const href = escapeShellHtml(`${input.origin}/f/${input.dropId}`);
  const prompt = input.prompt ? input.prompt.trim() : '';
  const promptHtml = prompt ? `<span class="v-prompt">${escapeShellHtml(prompt)}</span>` : '';
  return `<span class="v-collect">${promptHtml}<a href="${href}">💬 Leave a reaction</a></span>`;
}

function escapeShellHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isolatedDropIdFromHost(hostname: string): string | null {
  const suffix = '.drops.shippie.app';
  if (!hostname.endsWith(suffix)) return null;
  const id = hostname.slice(0, -suffix.length);
  return normalizeDropId(id);
}

export function isolatedDropIdFromPath(hostname: string, pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  if (hostname === 'drops.shippie.app') {
    const id = parts[0];
    return id ? normalizeDropId(id) : null;
  }
  if (parts[0] === 'd') {
    const id = parts[1];
    return id ? normalizeDropId(id) : null;
  }
  return null;
}

export function normalizeDropId(input: string): string | null {
  const id = input.trim().toLowerCase();
  return /^drp-[a-f0-9]{12}$/.test(id) ? id : null;
}

function parseDropMode(value: unknown): DropMode | undefined {
  if (value === 'live' || value === 'preview') return value;
  return undefined;
}

function parseEntryKind(value: unknown): DropEntryKind {
  if (typeof value !== 'string') return 'file';
  const kind = value.trim().toLowerCase();
  switch (kind) {
    case 'html':
    case 'svg':
    case 'image':
    case 'audio':
    case 'video':
    case 'pdf':
    case 'text':
    case 'markdown':
    case 'data':
    case 'archive':
    case 'binary':
    case 'file':
    case 'live-site':
    case 'sealed':
      return kind;
    default:
      return 'file';
  }
}

/** Parse the optional `collect` block off a JSON create payload. Ignores malformed input. */
function parseCollect(value: unknown): CollectCreatePayload | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const mode = raw.mode === 'board' ? 'board' : raw.mode === 'feedback' ? 'feedback' : undefined;
  const publicKeyB64 = typeof raw.publicKeyB64 === 'string' ? raw.publicKeyB64 : undefined;
  if (!mode || !publicKeyB64) return undefined;
  // Structured reply fields are configured at create time; the client sends them
  // in the collect block. Validate server-side (caps, slug ids, drops empties);
  // normalise an empty result to undefined so we don't persist an empty schema.
  const validatedFields = raw.fields !== undefined ? validateFields(raw.fields) : [];
  const fields = validatedFields.length ? validatedFields : undefined;
  return {
    mode,
    publicKeyB64,
    prompt: typeof raw.prompt === 'string' ? raw.prompt : undefined,
    fields,
    replyCta: typeof raw.replyCta === 'string' ? raw.replyCta : undefined,
  };
}

export interface ParsedDropPayload {
  files: DropFile[];
  title?: string | null;
  privacy?: DropPrivacy;
  ttlHours?: number;
  source?: DropSource;
  collect?: CollectCreatePayload;
  sealVersion?: 2;
  meta?: SealedV2Meta;
  dropMode?: DropMode;
}

/** The canonical R2 path / entry for a v2 sealed Drop's single ciphertext
 *  envelope object. `chooseEntryPath` selects it, and the loader's
 *  `fetch('./__ciphertext')` is routed to it by `serveDrop`. */
export const SEALED_V2_ENVELOPE_PATH = 'sealed.json';

/** Parse the v2 ciphertext-envelope shape off a JSON create payload, if present.
 *  The single uploaded "file" IS the envelope JSON (the R2 object bytes). */
function parseSealedV2(raw: Record<string, unknown>): { files: DropFile[]; meta: SealedV2Meta } | null {
  if (raw.seal_version !== 2 && raw.sealVersion !== 2) return null;
  const env = raw.sealed;
  const meta = raw.meta;
  if (!env || typeof env !== 'object' || !isSealedV2Meta(meta)) return null;
  const envelope = env as Record<string, unknown>;
  if (envelope.v !== 2 || typeof envelope.sealId !== 'string' || typeof envelope.iv !== 'string' || typeof envelope.ct !== 'string') {
    return null;
  }
  // Persist the envelope exactly as the loader expects to fetch it back.
  const bytes = textEncoder.encode(JSON.stringify({ v: 2, sealId: envelope.sealId, iv: envelope.iv, ct: envelope.ct }));
  return { files: [{ path: SEALED_V2_ENVELOPE_PATH, bytes }], meta };
}

export function filesFromJsonPayload(payload: unknown): ParsedDropPayload | { error: string } {
  if (!payload || typeof payload !== 'object') return { error: 'invalid_json' };
  const raw = payload as Record<string, unknown>;
  const sealedV2 = parseSealedV2(raw);
  if (sealedV2) {
    return {
      files: sealedV2.files,
      title: typeof raw.title === 'string' ? raw.title : null,
      privacy: 'sealed',
      ttlHours: typeof raw.ttl_hours === 'number' ? raw.ttl_hours : undefined,
      source: parseSource(raw.source),
      collect: parseCollect(raw.collect),
      sealVersion: 2,
      meta: sealedV2.meta,
      dropMode: 'preview',
    };
  }
  const files: DropFile[] = [];
  const html = typeof raw.html_content === 'string' ? raw.html_content : typeof raw.html === 'string' ? raw.html : null;
  if (html != null) files.push({ path: 'index.html', bytes: textEncoder.encode(html) });
  const svg = typeof raw.svg_content === 'string' ? raw.svg_content : typeof raw.svg === 'string' ? raw.svg : null;
  if (svg != null) files.push({ path: files.length === 0 ? 'index.svg' : 'asset.svg', bytes: textEncoder.encode(svg) });
  if (raw.files && typeof raw.files === 'object' && !Array.isArray(raw.files)) {
    for (const [path, value] of Object.entries(raw.files as Record<string, unknown>)) {
      if (typeof value !== 'string') return { error: `file ${path} must be a string` };
      files.push({ path, bytes: textEncoder.encode(value) });
    }
  }
  return {
    files,
    title: typeof raw.title === 'string' ? raw.title : null,
    privacy: parsePrivacy(raw.privacy),
    ttlHours: typeof raw.ttl_hours === 'number' ? raw.ttl_hours : undefined,
    source: parseSource(raw.source),
    collect: parseCollect(raw.collect),
    dropMode: parseDropMode(raw.drop_mode ?? raw.dropMode),
  };
}

export async function filesFromFormData(form: FormData): Promise<{ files: DropFile[]; title?: string | null; privacy?: DropPrivacy; ttlHours?: number; source?: DropSource; collect?: CollectCreatePayload; dropMode?: DropMode } | { error: string }> {
  const files: DropFile[] = [];
  const zip = form.get('zip');
  if (zip instanceof File) {
    const extracted = extractZipSafe(new Uint8Array(await zip.arrayBuffer()));
    if (!extracted.ok) return { error: extracted.reason };
    files.push(...[...extracted.files.entries()].map(([path, bytes]) => ({ path, bytes })));
  }

  for (const file of form.getAll('files')) {
    if (!(file instanceof File)) continue;
    files.push({ path: file.name || `file-${files.length + 1}`, bytes: new Uint8Array(await file.arrayBuffer()) });
  }
  const single = form.get('file');
  if (single instanceof File) {
    files.push({ path: single.name || 'index.html', bytes: new Uint8Array(await single.arrayBuffer()) });
  }
  const html = form.get('html_content') ?? form.get('html');
  if (typeof html === 'string' && html.length > 0) {
    files.push({ path: 'index.html', bytes: textEncoder.encode(html) });
  }
  const svg = form.get('svg_content') ?? form.get('svg');
  if (typeof svg === 'string' && svg.length > 0) {
    files.push({ path: files.length === 0 ? 'index.svg' : 'asset.svg', bytes: textEncoder.encode(svg) });
  }

  const ttlRaw = form.get('ttl_hours');
  const ttlHours = typeof ttlRaw === 'string' && ttlRaw.trim() ? Number(ttlRaw) : undefined;
  return {
    files,
    title: typeof form.get('title') === 'string' ? String(form.get('title')) : null,
    privacy: parsePrivacy(form.get('privacy')),
    ttlHours: Number.isFinite(ttlHours) ? ttlHours : undefined,
    source: parseSource(form.get('source')),
    dropMode: parseDropMode(form.get('drop_mode') ?? form.get('dropMode')),
  };
}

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

async function checkDropRateLimit(input: {
  db: D1Database;
  ownerUserId?: string | null;
  ipHash?: string | null;
}): Promise<{ ok: true } | { ok: false; reason: string; retryAfterMs: number }> {
  const now = Date.now();
  const hourIso = new Date(now - 60 * 60 * 1000).toISOString();
  const authed = Boolean(input.ownerUserId);
  const keyValue = authed ? input.ownerUserId! : input.ipHash ?? 'unknown';
  // Two clear limits: a LIVE FOOTPRINT ("how many drops you can keep live at
  // once") and an hourly BURST guard (anti-flood, since churn would defeat a
  // pure footprint). Deleting/expiring a drop frees a live slot immediately.
  const liveLimit = authed ? 100 : 10;
  const hourLimit = authed ? 30 : 5;

  const liveWhere = authed
    ? "owner_user_id = ? AND state = 'live'"
    : "owner_user_id IS NULL AND ip_hash = ? AND state = 'live'";
  const burstWhere = authed
    ? "owner_user_id = ? AND state NOT IN ('deleted','expired','suspended')"
    : "owner_user_id IS NULL AND ip_hash = ? AND state NOT IN ('deleted','expired','suspended')";
  const [live, hour] = await Promise.all([
    input.db.prepare(`SELECT COUNT(*) AS c FROM drops WHERE ${liveWhere}`).bind(keyValue).first<{ c: number }>(),
    input.db.prepare(`SELECT COUNT(*) AS c FROM drops WHERE ${burstWhere} AND created_at >= ?`).bind(keyValue, hourIso).first<{ c: number }>(),
  ]);
  const liveCount = Number(live?.c ?? 0);
  const hourCount = Number(hour?.c ?? 0);
  const more = authed ? '' : ' Use a phrase or email to keep more.';
  if (hourCount >= hourLimit) {
    return {
      ok: false,
      reason: `You've published ${hourLimit} drops in the last hour — that's the limit for now. Try again in about an hour.${more} Deleting a drop frees up a slot straight away.`,
      retryAfterMs: 60 * 60 * 1000,
    };
  }
  if (liveCount >= liveLimit) {
    return {
      ok: false,
      reason: `You can keep ${liveLimit} drops live at once, and you're at ${liveCount}. Delete one to free a slot — it frees up straight away.${more}`,
      retryAfterMs: 60 * 60 * 1000,
    };
  }
  return { ok: true };
}

/** Current live-drop footprint + the cap, so the UI can show "N of M live". */
export async function dropFootprint(input: {
  db: D1Database;
  ownerUserId?: string | null;
  ipHash?: string | null;
}): Promise<{ liveUsed: number; liveLimit: number; hourlyLimit: number }> {
  const authed = Boolean(input.ownerUserId);
  const keyValue = authed ? input.ownerUserId! : input.ipHash ?? 'unknown';
  const liveWhere = authed
    ? "owner_user_id = ? AND state = 'live'"
    : "owner_user_id IS NULL AND ip_hash = ? AND state = 'live'";
  const live = await input.db.prepare(`SELECT COUNT(*) AS c FROM drops WHERE ${liveWhere}`).bind(keyValue).first<{ c: number }>();
  return { liveUsed: Number(live?.c ?? 0), liveLimit: authed ? 100 : 10, hourlyLimit: authed ? 30 : 5 };
}

async function loadAuthorizedDrop(input: {
  db: D1Database;
  id: string;
  ownerUserId?: string | null;
  deleteToken?: string | null;
}): Promise<{
  ok: true;
  row: {
    id: string;
    privacy: DropPrivacy;
    owner_user_id: string | null;
    delete_token_hash: string | null;
    state: DropStateName;
    active_version_id: string | null;
    ip_hash: string | null;
    expires_at: string;
    deleted_at: string | null;
    collection_id: string | null;
  };
} | { ok: false; status: number; error: string }> {
  const id = normalizeDropId(input.id);
  if (!id) return { ok: false, status: 404, error: 'drop_not_found' };
  const row = await input.db.prepare(
    `SELECT id, privacy, owner_user_id, delete_token_hash, state, active_version_id, ip_hash, expires_at, deleted_at, collection_id
     FROM drops
     WHERE id = ?
     LIMIT 1`,
  ).bind(id).first<{
    id: string;
    privacy: DropPrivacy;
    owner_user_id: string | null;
    delete_token_hash: string | null;
    state: DropStateName;
    active_version_id: string | null;
    ip_hash: string | null;
    expires_at: string;
    deleted_at: string | null;
    collection_id: string | null;
  }>();
  if (!row) return { ok: false, status: 404, error: 'drop_not_found' };

  let allowed = Boolean(input.ownerUserId && row.owner_user_id === input.ownerUserId);
  if (!allowed && input.deleteToken && row.delete_token_hash) {
    allowed = await sha256Hex(textEncoder.encode(input.deleteToken)) === row.delete_token_hash;
  }
  if (!allowed) return { ok: false, status: 403, error: 'forbidden' };
  return { ok: true, row };
}

// Single source of truth for the blocked list lives in $lib/drops/accepted-types
// so the server validator, the /drops UI, and the docs can never drift.
function fileExtensionOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? path.slice(dot).toLowerCase() : '';
}

function normalizeDropFiles(input: DropFile[]): { ok: true; files: DropFile[] } | { ok: false; reason: string } {
  const files: DropFile[] = [];
  const seen = new Set<string>();
  for (const file of input) {
    const safe = sanitizeZipEntryPath(file.path || '');
    if (!safe.ok) return { ok: false, reason: `That file name can't be used: "${file.path}". Try renaming it.` };
    if (safe.path.startsWith('__shippie/')) return { ok: false, reason: 'File names starting with "__shippie/" are reserved by the platform — please rename.' };
    if (seen.has(safe.path)) return { ok: false, reason: `Two files are named "${safe.path}" — give each file a unique name.` };
    const ext = fileExtensionOf(safe.path);
    if (BLOCKED_DROP_EXTENSIONS.has(ext)) {
      return { ok: false, reason: `Drops can't host ${ext} files (apps/installers). Try a web page, image, PDF, or document instead.` };
    }
    seen.add(safe.path);
    files.push({ path: safe.path, bytes: file.bytes });
  }
  if (files.length === 0) return { ok: false, reason: 'Add at least one file to drop.' };
  // No index requirement: a single file of any kind becomes the page, and
  // multi-file drops auto-pick a sensible entry (see chooseEntryPath).
  return { ok: true, files };
}

/** A sealed Drop is one encrypted artefact; cap the loader so a huge ciphertext
 *  can't be base64-decoded + AES-decrypted synchronously in the viewer's tab. */
const SEALED_MAX_LOADER_BYTES = 4 * 1024 * 1024;

/**
 * Whether a payload carries the sealed-loader signature (single index.html with
 * the v1 markers). Cheap structural check used to *infer and lock* privacy at
 * create time — `validateSealedDropFiles` then enforces the full sealed shape.
 */
export function hasSealedLoaderSignature(files: DropFile[]): boolean {
  if (files.length !== 1 || files[0]?.path !== 'index.html') return false;
  const html = new TextDecoder().decode(files[0].bytes);
  return html.includes('data-shippie-sealed-drop="v1"') && html.includes('id="sealed-payload"');
}

export function validateSealedDropFiles(files: DropFile[]): { ok: true } | { ok: false; reason: string } {
  if (files.length !== 1 || files[0]?.path !== 'index.html') {
    return { ok: false, reason: 'Sealed Drops must upload one encrypted index.html loader.' };
  }
  if (files[0].bytes.byteLength > SEALED_MAX_LOADER_BYTES) {
    return { ok: false, reason: 'Sealed Drop is too large (max 4 MB). Seal a single artefact, not a bundle.' };
  }
  const html = new TextDecoder().decode(files[0].bytes);
  if (!html.includes('data-shippie-sealed-drop="v1"') || !html.includes('id="sealed-payload"')) {
    return { ok: false, reason: 'Sealed Drops must be encrypted by the Shippie Drop client.' };
  }
  // Inspect the structural loader only — strip the encrypted payload blob first,
  // since base64url ciphertext can incidentally contain "allow-…" substrings.
  const structural = html.replace(/<script id="sealed-payload"[^>]*>[\s\S]*?<\/script>/i, '');
  // Exact-match sandbox allowlist: decrypted HTML/SVG previews run in a bare
  // sandbox with no permissions. A viewer can show content; execution stays off.
  const sandboxAssignments = structural.match(/sandbox(?:["']?\s*,\s*["'][^"']*["']|=["'][^"']*["'])/gi) ?? [];
  const sandboxTokens = sandboxAssignments.flatMap((assignment) => {
    const match = assignment.match(/["']([^"']*)["']\s*\)?$/);
    return (match?.[1] ?? '').trim().split(/\s+/).filter(Boolean).map((token) => token.toLowerCase());
  });
  if (sandboxAssignments.length === 0) {
    return { ok: false, reason: 'Sealed Drop renderer must sandbox decrypted content.' };
  }
  if (sandboxTokens.length > 0) {
    return { ok: false, reason: `Sealed Drop renderer must use a bare sandbox (found ${sandboxTokens[0]}).` };
  }
  return { ok: true };
}

/**
 * v2 ceiling for the single sealed ciphertext object. v1 capped the loader at
 * 4 MB because the whole ciphertext was inlined + base64-decoded synchronously
 * in the viewer's tab. v2 streams the ciphertext separately, so we keep the
 * full authenticated-upload ceiling (`MAX_AUTHED_BYTES`) instead — an image or
 * PDF can now be sealed. (Ciphertext is ~the plaintext size + a 16-byte GCM
 * tag; the create path still re-checks `MAX_*_BYTES` per identity.)
 */
export const SEALED_V2_MAX_CIPHERTEXT_BYTES = MAX_AUTHED_BYTES;

/**
 * Tighter ceiling for sealed audio/video. The recipient's browser base64-decodes
 * and AES-decrypts the whole ciphertext synchronously before it can build a blob
 * URL; a 50 MB media file is a poor unlock experience (and an easy way to pin a
 * tab). Audio & video seal up to 15 MB; other formats keep the full cap.
 */
export const SEALED_V2_MEDIA_MAX_BYTES = 15 * 1024 * 1024;

interface SealedV2Meta {
  sealId: string;
  mime: string;
  name: string;
  size: number;
  formatGroup: string;
}

function isSealedV2Meta(meta: unknown): meta is SealedV2Meta {
  if (!meta || typeof meta !== 'object') return false;
  const m = meta as Record<string, unknown>;
  return (
    typeof m.sealId === 'string' && m.sealId.length > 0 &&
    typeof m.mime === 'string' && m.mime.length > 0 &&
    typeof m.name === 'string' && m.name.length > 0 &&
    typeof m.size === 'number' && Number.isFinite(m.size) &&
    typeof m.formatGroup === 'string' && m.formatGroup.length > 0
  );
}

/**
 * v2 sealed validator: the upload is one opaque ciphertext object plus the
 * non-secret render metadata. Shippie never sees plaintext, so there is NO
 * content inspection here (no html fingerprint, no sandbox-token scan, no
 * pattern scan — that proactive scan ran client-side in `presealScan` before
 * encryption). We only check the structural envelope: exactly one file, within
 * the raised size cap, and a well-formed `meta`. Legacy/v1 Drops keep using
 * `validateSealedDropFiles`.
 */
export function validateSealedDropFilesV2(
  files: DropFile[],
  meta: SealedV2Meta,
): { ok: true } | { ok: false; status?: number; reason: string } {
  if (!isSealedV2Meta(meta)) {
    return { ok: false, status: 400, reason: 'Sealed Drop metadata is missing or malformed.' };
  }
  if (files.length !== 1) {
    return { ok: false, status: 400, reason: 'A sealed Drop is exactly one encrypted object.' };
  }
  const bytes = files[0]?.bytes;
  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, status: 400, reason: 'The sealed Drop is empty.' };
  }
  // Audio & video carry a tighter cap (synchronous decrypt cost in the viewer).
  const isMedia = meta.formatGroup === 'Audio & video' || /^(?:audio|video)\//i.test(meta.mime);
  const cap = isMedia ? SEALED_V2_MEDIA_MAX_BYTES : SEALED_V2_MAX_CIPHERTEXT_BYTES;
  if (bytes.byteLength > cap) {
    const human = isMedia ? '15 MB' : `${Math.round(cap / (1024 * 1024))} MB`;
    return { ok: false, status: 413, reason: `Sealed Drop is too large (limit is ${human}).` };
  }
  return { ok: true };
}

function classifyDropEntry(input: {
  files: DropFile[];
  entryPath: string;
  requestedMode?: DropMode;
  privacy: DropPrivacy;
  sealedV2: boolean;
}): { ok: true; dropMode: DropMode; entryKind: DropEntryKind } | { ok: false; status: number; reason: string } {
  if (input.privacy === 'sealed' || input.sealedV2) {
    if (input.requestedMode === 'live') {
      return {
        ok: false,
        status: 400,
        reason: 'Live Drops are not available for sealed files yet. Share it as a safe preview.',
      };
    }
    return { ok: true, dropMode: 'preview', entryKind: 'sealed' };
  }

  const entryKind = entryKindForPath(input.entryPath);
  const htmlEntry = isHtmlPath(input.entryPath);
  if (input.requestedMode === 'live') {
    if (!htmlEntry) {
      return {
        ok: false,
        status: 400,
        reason: 'A Live Drop needs an HTML entry file, usually index.html.',
      };
    }
    return { ok: true, dropMode: 'live', entryKind: 'live-site' };
  }

  if (htmlEntry && looksLikeLiveSite(input.files, input.entryPath)) {
    return { ok: true, dropMode: 'live', entryKind: 'live-site' };
  }

  return { ok: true, dropMode: 'preview', entryKind };
}

function looksLikeLiveSite(files: DropFile[], entryPath: string): boolean {
  if (files.length <= 1) return false;
  const lowerEntry = entryPath.toLowerCase();
  const hasIndex = lowerEntry === 'index.html' || lowerEntry.endsWith('/index.html') || lowerEntry === 'index.htm' || lowerEntry.endsWith('/index.htm');
  return hasIndex && files.some((file) => file.path !== entryPath && isWebAssetPath(file.path));
}

function isWebAssetPath(path: string): boolean {
  const lower = path.toLowerCase();
  return [
    '.css',
    '.js',
    '.mjs',
    '.json',
    '.webmanifest',
    '.manifest',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.avif',
    '.gif',
    '.svg',
    '.ico',
    '.woff',
    '.woff2',
    '.ttf',
    '.otf',
    '.mp3',
    '.mp4',
    '.webm',
    '.wav',
    '.ogg',
    '.wasm',
  ].some((ext) => lower.endsWith(ext));
}

function chooseEntryPath(files: DropFile[]): string {
  const isHtml = (p: string) => p.toLowerCase().endsWith('.html') || p.toLowerCase().endsWith('.htm');
  return (
    // explicit entry names first
    files.find((file) => file.path === 'index.html')?.path
    ?? files.find((file) => file.path === 'index.htm')?.path
    ?? files.find((file) => file.path === 'index.svg')?.path
    // then any HTML page in the bundle
    ?? files.find((file) => isHtml(file.path))?.path
    // then a single SVG/image/PDF/etc. — the lone file IS the page
    ?? files.find((file) => file.path.toLowerCase().endsWith('.svg'))?.path
    // finally fall back to the first file (single-file drops of any type)
    ?? files[0]!.path
  );
}

function isHtmlPath(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

function entryKindForPath(path: string): DropEntryKind {
  const lower = path.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.svg')) return 'svg';
  if (/\.(png|jpe?g|webp|avif|gif|bmp|ico)$/.test(lower)) return 'image';
  if (/\.(mp3|wav|ogg)$/.test(lower)) return 'audio';
  if (/\.(mp4|webm)$/.test(lower)) return 'video';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.md')) return 'markdown';
  if (/\.(txt|csv)$/.test(lower)) return 'text';
  if (/\.(json|xml|webmanifest|manifest)$/.test(lower)) return 'data';
  if (lower.endsWith('.zip')) return 'archive';
  return 'file';
}

function scanSummary(policy: ReturnType<typeof runLocalToolPolicyScan>, security: ReturnType<typeof runSecurityScan>, fileCount: number, totalBytes: number): Record<string, unknown> {
  return {
    policy: {
      passed: policy.passed,
      status: policy.status,
      blocks: policy.blocks,
      warns: policy.warns,
      findings: policy.findings.slice(0, 12),
    },
    security: {
      blocks: security.blocks,
      warns: security.warns,
      infos: security.infos,
      findings: security.findings.slice(0, 12),
    },
    fileCount,
    totalBytes,
  };
}

function contentTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.csv')) return 'text/csv; charset=utf-8';
  if (lower.endsWith('.xml')) return 'application/xml; charset=utf-8';
  if (lower.endsWith('.webmanifest') || lower.endsWith('.manifest')) return 'application/manifest+json';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function summarizeMime(files: DropFile[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of files) {
    const type = contentTypeForPath(file.path).split(';')[0]!;
    counts[type] = (counts[type] ?? 0) + 1;
  }
  return counts;
}

function computeState(state: DropState): DropState {
  if (state.state === 'deleted' || state.state === 'suspended' || state.state === 'missing') return state;
  if (state.expiresAt && Date.parse(state.expiresAt) <= Date.now()) {
    return { ...state, state: 'expired' };
  }
  return { ...state, state: 'live' };
}

async function writeDropState(db: D1Database, kv: KVNamespace | undefined, id: string, state: DropState): Promise<void> {
  if (state.state === 'expired') {
    await db.prepare(`UPDATE drops SET state = 'expired', updated_at = ? WHERE id = ? AND state = 'live'`)
      .bind(new Date().toISOString(), id)
      .run()
      .catch(() => {});
  }
  await kv?.put(`drops:${id}:state`, JSON.stringify(state), { expirationTtl: 3600 }).catch(() => {});
}

/**
 * Hard-purge the cached state so the next request re-reads D1 authoritatively.
 * This is the real kill switch: without it, a stale `live` KV entry keeps
 * serving a suspended/deleted Drop until its TTL expires (up to an hour).
 */
async function purgeDropStateCache(kv: KVNamespace | undefined, id: string): Promise<void> {
  await kv?.delete(`drops:${id}:state`).catch(() => {});
}

function ttlForExpiry(expiresAt: string | undefined): number {
  const ms = expiresAt ? Date.parse(expiresAt) - Date.now() : NaN;
  if (!Number.isFinite(ms)) return 3600;
  return Math.max(60, Math.floor(ms / 1000) + 3600);
}

/** Where browsers POST CSP violation reports (absolute — drops run on isolated origins). */
const CSP_REPORT_URI = 'https://shippie.app/api/csp-report';

function shareableDropCsp(): string {
  // Shareable Drops are public, scanned web pages that all share the
  // drops.shippie.app origin (per-id subdomains aren't covered by the
  // single-label *.shippie.app cert). So we sandbox WITHOUT allow-same-origin:
  // each Drop renders as an opaque origin, isolated from sibling Drops and the
  // host (no shared localStorage/cookies). That also closes the cheap
  // credential-exfiltration channels:
  //   - form POST            -> form-action 'none' (+ sandbox omits allow-forms)
  //   - fetch/XHR/beacon      -> connect-src 'self'
  //   - top navigation / popups -> sandbox omits allow-top-navigation/allow-popups
  // Trade-off: artefacts can't use localStorage/cookies (fine for static Drops).
  // Residual (img-beacon) is covered by the phishing scanner, reporting + kill switch.
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com https://esm.sh",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    'sandbox allow-scripts',
    `report-uri ${CSP_REPORT_URI}`,
  ].join('; ');
}

function shareableHtmlPreviewCsp(): string {
  // Raw HTML preview source for the Shippie viewer iframe. The outer viewer is
  // itself CSP-sandboxed into an opaque origin, so `frame-ancestors 'self'`
  // would block this child frame. The content is still inert: scripts, network,
  // forms, top-nav and popups stay closed, and the iframe also carries sandbox.
  return [
    "default-src 'self'",
    "script-src 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    'sandbox',
    `report-uri ${CSP_REPORT_URI}`,
  ].join('; ');
}

function liveDropShellCsp(): string {
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "frame-src 'self'",
    "connect-src https://shippie.app",
    "img-src data: blob:",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_URI}`,
  ].join('; ');
}

function liveDropRuntimeCsp(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
    'sandbox allow-scripts',
    `report-uri ${CSP_REPORT_URI}`,
  ].join('; ');
}

/**
 * Inject metadata-only Open Graph tags into the v2 loader shell's `<head>`.
 * Crucially these carry NO plaintext — only the lock marker, the (non-secret)
 * format group, and the expiry. A link unfurl shows "🔒 A Drop · <group> ·
 * expires <when>" and nothing about the sealed content.
 */
function injectSealedOgTags(
  loaderHtml: string,
  meta: { title: string; formatGroup: string; expiresAt: string },
): string {
  const when = formatExpiryWhen(meta.expiresAt);
  const desc = `🔒 A Drop · ${meta.formatGroup}${when ? ` · expires ${when}` : ''}`;
  const og = [
    `<meta property="og:title" content="${escapeShellHtml(desc)}">`,
    `<meta property="og:description" content="${escapeShellHtml('Sealed from Shippie — only the link holder can open it.')}">`,
    `<meta name="description" content="${escapeShellHtml(desc)}">`,
    `<meta name="robots" content="noindex">`,
  ].join('\n  ');
  // Place right after <head> so it unfurls regardless of the rest of the shell.
  return loaderHtml.replace(/<head>/i, `<head>\n  ${og}`);
}

function formatExpiryWhen(expiresAt: string): string {
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(ms));
  } catch {
    return '';
  }
}

/**
 * OUTER loader CSP for a v2 sealed Drop. The loader shell needs to fetch its
 * own `./__ciphertext` (connect-src 'self'), run its inline decrypt+render
 * script (script-src 'unsafe-inline'), and paint decrypted media from blob:
 * URLs (img/media/font/frame blob:). Decrypted html/svg renders inside a
 * sandboxed iframe whose INNER CSP (connect-src 'none') is emitted by the
 * loader string itself, so the outer policy can allow blob: frame-src safely.
 */
export function sealedLoaderCsp(): string {
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    'img-src blob: data:',
    'media-src blob:',
    'font-src blob: data:',
    "connect-src 'self'",
    'frame-src blob:',
    "base-uri 'none'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_URI}`,
  ].join('; ');
}

function sealedDropCsp(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_URI}`,
  ].join('; ');
}

function plain(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function gone(body: string): Response {
  return plain(body, 410);
}

function titleFromEntry(entryPath: string): string {
  const name = entryPath.split('/').at(-1)?.replace(/\.[^.]+$/, '') || 'Drop';
  return name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function clampTtl(ttlHours: number | undefined, authed: boolean): number {
  const fallback = authed ? DEFAULT_AUTHED_TTL_HOURS : DEFAULT_ANON_TTL_HOURS;
  const max = authed ? MAX_AUTHED_TTL_HOURS : MAX_ANON_TTL_HOURS;
  if (!Number.isFinite(ttlHours) || !ttlHours || ttlHours <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.floor(ttlHours)));
}

function parsePrivacy(input: unknown): DropPrivacy | undefined {
  return input === 'sealed' ? 'sealed' : input === 'shareable' ? 'shareable' : undefined;
}

function parseSource(input: unknown): DropSource | undefined {
  return input === 'mcp' || input === 'cli' || input === 'web' || input === 'api' ? input : undefined;
}

function mintDropId(): string {
  return `drp-${randomHex(6)}`;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function concatenateForHash(files: DropFile[]): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    parts.push(textEncoder.encode(`${file.path}\0${file.bytes.byteLength}\0`));
    parts.push(file.bytes);
  }
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}
