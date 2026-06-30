/**
 * Agent-ready API tokens (W2 — drops platform).
 *
 * A single owner-attributed bearer credential that a UI form OR a future MCP
 * tool can present to mint a card via POST /api/cards. Mirrors `cli-auth.ts`
 * (token format, SHA-256-hash-only storage, revoke + last_used_at audit) but
 * is scoped to card authoring (`cards:write`) and backed by `api_tokens`
 * (migration 0089).
 *
 * `resolveOwner(event)` is the unified resolver (review C5): web session first,
 * else `Authorization: Bearer <token>`. So an agent acting AS the owner can
 * call the endpoint headlessly with the owner's attribution intact.
 */
import type { D1Database } from '@cloudflare/workers-types';
import type { RequestEvent } from '@sveltejs/kit';
import { sha256Hex } from '$server/crypto/sha256';

/** Token format: `shpa_<64 hex chars>` (32 random bytes). */
const TOKEN_PREFIX = 'shpa_';
const DEFAULT_SCOPES = 'cards:write';

const textEncoder = new TextEncoder();

export interface IssueApiTokenInput {
  db: D1Database;
  ownerUserId: string;
  name?: string | null;
  scopes?: string | string[] | null;
}

export interface IssueApiTokenResult {
  id: string;
  token: string;
}

export interface ResolveApiTokenInput {
  db: D1Database;
  token: string;
}

export interface ResolvedApiToken {
  ownerUserId: string;
  scopes: string;
  tokenId: string;
}

export type OwnerVia = 'session' | 'api_token';

export interface ResolvedOwner {
  ownerUserId: string;
  via: OwnerVia;
  scopes?: string;
}

/**
 * Mint an API token for an owner. Stores only the SHA-256 hash; the plaintext
 * `token` is returned ONCE and never recoverable afterwards.
 */
export async function issueApiToken(input: IssueApiTokenInput): Promise<IssueApiTokenResult> {
  const id = crypto.randomUUID();
  const token = `${TOKEN_PREFIX}${randomHex(32)}`;
  const tokenHash = await sha256Hex(token);
  const scopes = normalizeScopes(input.scopes);

  await input.db
    .prepare(
      `INSERT INTO api_tokens (id, owner_user_id, token_hash, name, scopes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, input.ownerUserId, tokenHash, input.name ?? null, scopes, new Date().toISOString())
    .run();

  return { id, token };
}

/**
 * Resolve a plaintext bearer token to its owner. Hash lookup; ignores revoked
 * tokens; best-effort `last_used_at` bump (fire-and-forget so a failed audit
 * write never fails the request). Returns null on any miss.
 */
export async function resolveApiToken(input: ResolveApiTokenInput): Promise<ResolvedApiToken | null> {
  const token = input.token?.trim();
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await input.db
    .prepare(`SELECT id, owner_user_id, scopes, revoked_at FROM api_tokens WHERE token_hash = ? LIMIT 1`)
    .bind(tokenHash)
    .first<{ id: string; owner_user_id: string; scopes: string; revoked_at: string | null }>();

  if (!row) return null;
  if (row.revoked_at) return null;

  // Best-effort audit; do not await-block the request on it.
  input.db
    .prepare(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), row.id)
    .run()
    .catch(() => {
      /* ignore */
    });

  return { ownerUserId: row.owner_user_id, scopes: row.scopes, tokenId: row.id };
}

/**
 * Unified owner resolver (review C5). Web session takes precedence (already
 * validated by hooks.server.ts into event.locals.user); otherwise an
 * `Authorization: Bearer <token>` API token. Returns the owner id + how we
 * resolved it, or null if neither credential is present/valid.
 */
export async function resolveOwner(event: RequestEvent): Promise<ResolvedOwner | null> {
  // Session first — an interactive owner in the UI.
  if (event.locals.user) {
    return { ownerUserId: event.locals.user.id, via: 'session' };
  }

  // Then a headless API token — an agent acting AS the owner.
  const db = event.platform?.env.DB;
  if (!db) return null;

  const token = bearerToken(event.request.headers.get('authorization'));
  if (!token) return null;

  const resolved = await resolveApiToken({ db, token });
  if (!resolved) return null;

  return { ownerUserId: resolved.ownerUserId, via: 'api_token', scopes: resolved.scopes };
}

/** Extract the bare token from an `Authorization: Bearer <token>` header. */
export function bearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) return null;
  const trimmed = authorizationHeader.replace(/^Bearer\s+/i, '').trim();
  return trimmed || null;
}

function normalizeScopes(scopes: string | string[] | null | undefined): string {
  if (Array.isArray(scopes)) {
    const joined = scopes.map((s) => s.trim()).filter(Boolean).join(' ');
    return joined || DEFAULT_SCOPES;
  }
  const trimmed = scopes?.trim();
  return trimmed || DEFAULT_SCOPES;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

