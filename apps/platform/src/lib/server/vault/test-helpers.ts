/**
 * Test-only fakes for the vault server (D1 / R2 / KV) + a helper to produce a
 * real client-signed register payload via @shippie/vault. Not a route, not a
 * runtime module — imported only by *.test.ts.
 */
import { deriveIdentity, mnemonicToSeed, importEcdsaPrivate, b64url, type VaultIdentity } from '@shippie/vault';
import type { VaultD1 } from './identity';

interface IdentityRecord { signing_pubkey: string; encryption_pubkey: string }
interface SessionRecord { token_hash: string; account_id: string; expires_at: string; revoked_at: string | null; last_seen_at: string | null }
interface ObjectRecord { account_id: string; app_slug: string; size: number; content_hash: string; schema_version: number; prev_content_hash: string | null; updated_at: string; vault_data_id?: string | null }
interface DataOwnerRecord { vault_data_id: string; account_id: string; role: string }
interface KeyWrapRecord { vault_data_id: string; account_id: string; wrapped_mk: string; alg: string }

interface TransferRecord { envelope: string; expires_at: number }

export interface DeviceRequestRecord {
  request_id: string;
  code: string;
  new_marker: string;
  status: string;
  expires_at: number;
  approved_at: string | null;
}

export class FakeVaultDb implements VaultD1 {
  identities = new Map<string, IdentityRecord>();
  sessions = new Map<string, SessionRecord>();
  objects = new Map<string, ObjectRecord>(); // key = `${account_id} ${app_slug}`
  transfers = new Map<string, TransferRecord>();
  deviceRequests = new Map<string, DeviceRequestRecord>();
  /** Phase 3b: vault_data_owners. key = `${vault_data_id} ${account_id}` */
  dataOwners = new Map<string, DataOwnerRecord>();
  /** Phase 3b: vault_key_wraps. key = `${vault_data_id} ${account_id}` */
  keyWraps = new Map<string, KeyWrapRecord>();

  prepare(sql: string) {
    const db = this;
    let args: unknown[] = [];
    const s = sql.replace(/\s+/g, ' ').trim();
    const stmt = {
      bind(...a: unknown[]) {
        args = a;
        return stmt;
      },
      async first<T = unknown>(): Promise<T | null> {
        if (s.includes('FROM vault_identities')) {
          return (db.identities.get(String(args[0])) as T) ?? null;
        }
        if (s.includes('FROM vault_sessions')) {
          return (db.sessions.get(String(args[0])) as T) ?? null;
        }
        if (s.includes('FROM vault_objects') && s.includes('app_slug = ?')) {
          return (db.objects.get(`${String(args[0])} ${String(args[1])}`) as T) ?? null;
        }
        // Phase 3b: SELECT vault_data_id FROM vault_data_owners WHERE account_id = ? AND role = ?
        if (s.includes('vault_data_id FROM vault_data_owners') || (s.includes('FROM vault_data_owners') && s.includes('account_id =') && s.includes('role ='))) {
          const accountId = String(args[0]);
          const role = String(args[1]);
          const row = [...db.dataOwners.values()].find(r => r.account_id === accountId && r.role === role);
          return (row ? { vault_data_id: row.vault_data_id } : null) as T;
        }
        // Phase 3b: SELECT role FROM vault_data_owners WHERE vault_data_id = ? AND account_id = ?
        if (s.includes('FROM vault_data_owners') && s.includes('vault_data_id =') && s.includes('account_id =')) {
          const vaultDataId = String(args[0]);
          const accountId = String(args[1]);
          const row = db.dataOwners.get(`${vaultDataId} ${accountId}`);
          return (row ? { role: row.role } : null) as T;
        }
        // Phase 3b: SELECT wrapped_mk, alg FROM vault_key_wraps WHERE vault_data_id = ? AND account_id = ?
        if (s.includes('FROM vault_key_wraps') && args.length === 2) {
          const vaultDataId = String(args[0]);
          const accountId = String(args[1]);
          return (db.keyWraps.get(`${vaultDataId} ${accountId}`) as T) ?? null;
        }
        // SELECT … FROM shippie_admin_device_requests WHERE code = ? AND status = ? AND expires_at > ?
        if (s.includes('FROM shippie_admin_device_requests') && s.includes('code =')) {
          const code = String(args[0]);
          const now = Number(args[1]);
          for (const row of db.deviceRequests.values()) {
            if (row.code === code && row.status === 'pending' && row.expires_at > now) {
              return row as T;
            }
          }
          return null;
        }
        // SELECT … FROM shippie_admin_device_requests WHERE request_id = ?
        if (s.includes('FROM shippie_admin_device_requests') && s.includes('request_id =')) {
          return (db.deviceRequests.get(String(args[0])) as T) ?? null;
        }
        return null;
      },
      async all<T = unknown>(): Promise<{ results: T[] }> {
        if (s.includes('FROM vault_objects') && !s.includes('app_slug = ?')) {
          const acct = String(args[0]);
          const rows = [...db.objects.values()].filter((o) => o.account_id === acct);
          return { results: rows as T[] };
        }
        // Phase 3b: SELECT vault_data_id, role FROM vault_data_owners WHERE account_id = ?
        if (s.includes('FROM vault_data_owners') && s.includes('account_id =') && !s.includes('vault_data_id =')) {
          const accountId = String(args[0]);
          const rows = [...db.dataOwners.values()].filter(r => r.account_id === accountId);
          return { results: rows as unknown as T[] };
        }
        // DELETE FROM vault_transfers WHERE id = ? AND expires_at > ? RETURNING envelope
        if (s.startsWith('DELETE FROM vault_transfers') && s.includes('RETURNING')) {
          const row = db.transfers.get(String(args[0]));
          if (row && row.expires_at > Number(args[1])) {
            db.transfers.delete(String(args[0]));
            return { results: [{ envelope: row.envelope }] as T[] };
          }
          return { results: [] };
        }
        // UPDATE shippie_admin_device_requests … WHERE code = ? AND status = 'pending' … RETURNING
        if (s.startsWith('UPDATE shippie_admin_device_requests') && s.includes('RETURNING')) {
          const code = String(args[0]);
          const now = Number(args[1]);
          for (const [, row] of db.deviceRequests) {
            if (row.code === code && row.status === 'pending' && row.expires_at > now) {
              row.status = 'approved';
              row.approved_at = new Date().toISOString();
              return { results: [{ request_id: row.request_id, new_marker: row.new_marker } as unknown as T] };
            }
          }
          return { results: [] };
        }
        // DELETE FROM shippie_admin_device_requests WHERE request_id = ? AND status = 'approved' RETURNING
        if (s.startsWith('DELETE FROM shippie_admin_device_requests') && s.includes('RETURNING')) {
          const requestId = String(args[0]);
          const row = db.deviceRequests.get(requestId);
          if (row && row.status === 'approved') {
            db.deviceRequests.delete(requestId);
            return { results: [{ new_marker: row.new_marker } as unknown as T] };
          }
          return { results: [] };
        }
        return { results: [] };
      },
      async run(): Promise<unknown> {
        // Phase 3b: vault_data_owners upserts / deletes
        if (s.startsWith('INSERT INTO vault_data_owners')) {
          const [vaultDataId, accountId, role] = args as string[];
          const key = `${vaultDataId} ${accountId}`;
          if (!db.dataOwners.has(key)) {
            db.dataOwners.set(key, { vault_data_id: vaultDataId!, account_id: accountId!, role: role! });
          } else if (s.includes('DO UPDATE SET role')) {
            db.dataOwners.get(key)!.role = role!;
          }
        } else if (s.startsWith('INSERT INTO vault_key_wraps')) {
          const [vaultDataId, accountId, wrappedMk, alg] = args as string[];
          const key = `${vaultDataId} ${accountId}`;
          db.keyWraps.set(key, { vault_data_id: vaultDataId!, account_id: accountId!, wrapped_mk: wrappedMk!, alg: alg! });
        } else if (s.startsWith('DELETE FROM vault_key_wraps') && s.includes('account_id = ?')) {
          db.keyWraps.delete(`${String(args[0])} ${String(args[1])}`);
        } else if (s.startsWith('DELETE FROM vault_key_wraps')) {
          const prefix = String(args[0]) + ' ';
          for (const k of [...db.keyWraps.keys()]) if (k.startsWith(prefix)) db.keyWraps.delete(k);
        } else if (s.startsWith('DELETE FROM vault_data_owners') && s.includes('account_id = ?')) {
          db.dataOwners.delete(`${String(args[0])} ${String(args[1])}`);
        } else if (s.startsWith('DELETE FROM vault_data_owners')) {
          const prefix = String(args[0]) + ' ';
          for (const k of [...db.dataOwners.keys()]) if (k.startsWith(prefix)) db.dataOwners.delete(k);
        } else if (s.startsWith('DELETE FROM vault_objects') && s.includes('vault_data_id = ?')) {
          const vaultDataId = String(args[0]);
          for (const [k, o] of db.objects) if (o.vault_data_id === vaultDataId) db.objects.delete(k);
        } else if (s.startsWith('INSERT INTO vault_identities')) {
          const [accountId, sp, ep] = args as string[];
          if (!db.identities.has(accountId!)) db.identities.set(accountId!, { signing_pubkey: sp!, encryption_pubkey: ep! });
        } else if (s.startsWith('INSERT INTO vault_sessions')) {
          const [tokenHash, accountId, expiresAt] = args as string[];
          db.sessions.set(tokenHash!, { token_hash: tokenHash!, account_id: accountId!, expires_at: expiresAt!, revoked_at: null, last_seen_at: null });
        } else if (s.startsWith('UPDATE vault_sessions') && s.includes('revoked_at')) {
          const tokenHash = String(args[args.length - 1]);
          const row = db.sessions.get(tokenHash);
          if (row) row.revoked_at = new Date().toISOString();
        } else if (s.startsWith('UPDATE vault_sessions') && s.includes('last_seen_at')) {
          const tokenHash = String(args[args.length - 1]);
          const row = db.sessions.get(tokenHash);
          if (row) row.last_seen_at = new Date().toISOString();
        } else if (s.startsWith('INSERT INTO vault_objects')) {
          const [accountId, appSlug, size, contentHash, schemaVersion, prevContentHash, vaultDataId] = args as [string, string, number, string, number, string | null, string | null | undefined];
          db.objects.set(`${accountId} ${appSlug}`, {
            account_id: accountId, app_slug: appSlug, size, content_hash: contentHash,
            schema_version: schemaVersion, prev_content_hash: prevContentHash, updated_at: new Date().toISOString(),
            vault_data_id: vaultDataId ?? null,
          });
        } else if (s.startsWith('DELETE FROM vault_objects') && s.includes('app_slug = ?')) {
          db.objects.delete(`${String(args[0])} ${String(args[1])}`);
        } else if (s.startsWith('DELETE FROM vault_objects')) {
          for (const [k, o] of db.objects) if (o.account_id === String(args[0])) db.objects.delete(k);
        } else if (s.startsWith('DELETE FROM vault_sessions')) {
          for (const [k, o] of db.sessions) if (o.account_id === String(args[0])) db.sessions.delete(k);
        } else if (s.startsWith('DELETE FROM vault_identities')) {
          db.identities.delete(String(args[0]));
        } else if (s.startsWith('INSERT INTO vault_transfers')) {
          db.transfers.set(String(args[0]), { envelope: String(args[1]), expires_at: Number(args[2]) });
        } else if (s.startsWith('DELETE FROM vault_transfers') && s.includes('expires_at <= ?')) {
          for (const [k, r] of db.transfers) if (r.expires_at <= Number(args[0])) db.transfers.delete(k);
        } else if (s.startsWith('INSERT INTO shippie_admin_device_requests')) {
          const [requestId, code, newMarker, expiresAt] = args as [string, string, string, number];
          db.deviceRequests.set(requestId!, {
            request_id: requestId!, code: code!, new_marker: newMarker!,
            status: 'pending', expires_at: expiresAt!, approved_at: null,
          });
        } else if (s.startsWith('DELETE FROM shippie_admin_device_requests') && s.includes('expires_at <=')) {
          for (const [k, r] of db.deviceRequests) if (r.expires_at <= Number(args[0])) db.deviceRequests.delete(k);
        }
        return {};
      },
    };
    return stmt;
  }
}

/** In-memory R2 fake (put/get/delete + prefix list), matching the bits the vault uses. */
export class FakeR2 {
  store = new Map<string, Uint8Array>();
  async put(key: string, value: ArrayBuffer | Uint8Array): Promise<void> {
    this.store.set(key, value instanceof Uint8Array ? value : new Uint8Array(value));
  }
  async get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null> {
    const v = this.store.get(key);
    if (!v) return null;
    const copy = v.slice();
    return { arrayBuffer: async () => copy.buffer as ArrayBuffer };
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
  async list(opts: { prefix: string }): Promise<{ objects: { key: string }[] }> {
    return { objects: [...this.store.keys()].filter((k) => k.startsWith(opts.prefix)).map((key) => ({ key })) };
  }
}

/** In-memory KV fake (get/put/delete with TTL ignored). */
export class FakeKv {
  store = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async put(key: string, value: string, _opts?: { expirationTtl?: number }): Promise<void> {
    this.store.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

/** Derive a real identity from a phrase (defaults to a fixed test phrase). */
export function testIdentity(phrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'): Promise<VaultIdentity> {
  return deriveIdentity(mnemonicToSeed(phrase));
}

/** Produce a `{signingPubkey, encryptionPubkey, sig}` register payload signed by the identity. */
export async function signedRegister(identity: VaultIdentity): Promise<{ signingPubkey: string; encryptionPubkey: string; sig: string }> {
  const signingPubkey = b64url(identity.signing.publicRaw);
  const encryptionPubkey = b64url(identity.encryption.publicRaw);
  const message = `shippie-vault-register:v1:${signingPubkey}`;
  const sig = await signMessage(identity, message);
  return { signingPubkey, encryptionPubkey, sig };
}

/** Sign an arbitrary message with the identity's signing key, returning b64url. */
export async function signMessage(identity: VaultIdentity, message: string): Promise<string> {
  const priv = await importEcdsaPrivate(identity.signing.jwk);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, new TextEncoder().encode(message)));
  return b64url(sig);
}
