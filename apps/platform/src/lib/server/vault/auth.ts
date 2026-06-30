/**
 * Vault auth: a stateless signature challenge (no PII, nothing to phish),
 * modeled on cli-auth.ts but keyed by signature instead of email approval.
 * Session tokens are stored only as SHA-256 hashes (hash-at-rest).
 */
import { lookupIdentity, type VaultD1 } from './identity';
import { b64url, bytesToHex, randomBytes, sha256Hex, verifySignature } from './crypto';

export interface VaultKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

const NONCE_TTL_S = 120;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const TOKEN_PREFIX = 'shpv_';

/** Step 1: hand out a single-use nonce bound to an accountId (KV, 120s TTL). */
export async function issueChallenge(kv: VaultKv, accountId: string): Promise<{ nonce: string }> {
  const nonce = b64url(randomBytes(32));
  await kv.put(`vault:nonce:${nonce}`, accountId, { expirationTtl: NONCE_TTL_S });
  return { nonce };
}

export type AuthResult = { token: string } | { error: 'bad-nonce' | 'unknown-identity' | 'bad-signature' };

/** Step 2: verify a signature over the nonce → mint a bearer token (stored hashed). */
export async function verifyAuth(
  db: VaultD1,
  kv: VaultKv,
  input: { accountId: string; nonce: string; sig: string },
): Promise<AuthResult> {
  const stored = await kv.get(`vault:nonce:${input.nonce}`);
  await kv.delete(`vault:nonce:${input.nonce}`); // single-use regardless of outcome
  if (!stored || stored !== input.accountId) return { error: 'bad-nonce' };
  const identity = await lookupIdentity(db, input.accountId);
  if (!identity) return { error: 'unknown-identity' };
  const message = `shippie-vault-auth:v1:${input.nonce}`;
  if (!(await verifySignature(identity.signingPubkey, message, input.sig))) return { error: 'bad-signature' };

  const token = TOKEN_PREFIX + bytesToHex(randomBytes(32));
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await db
    .prepare('INSERT INTO vault_sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
    .bind(tokenHash, input.accountId, expiresAt)
    .run();
  return { token };
}

/** Resolve a bearer token → accountId (or null). Standalone — never wired into resolveOwner. */
export async function authenticateVaultBearer(db: VaultD1, token: string): Promise<{ accountId: string } | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare('SELECT account_id, expires_at, revoked_at FROM vault_sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ account_id: string; expires_at: string; revoked_at: string | null }>();
  if (!row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  try {
    await db
      .prepare('UPDATE vault_sessions SET last_seen_at = ? WHERE token_hash = ?')
      .bind(new Date().toISOString(), tokenHash)
      .run();
  } catch {
    /* best-effort */
  }
  return { accountId: row.account_id };
}

/** Extract a `Bearer <token>` from a request's Authorization header. */
export function bearerFromRequest(request: Request): string | null {
  const h = request.headers.get('Authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export async function revokeSession(db: VaultD1, token: string): Promise<void> {
  const tokenHash = await sha256Hex(token);
  await db
    .prepare('UPDATE vault_sessions SET revoked_at = ? WHERE token_hash = ?')
    .bind(new Date().toISOString(), tokenHash)
    .run();
}
