/**
 * Vault identity registration + lookup. An identity is anonymous: the server
 * stores only `account_id = hash(signing pubkey)` plus the two public keys. A
 * register proves the caller controls the signing key by self-signing.
 */
import { accountIdFor, verifySignature } from './crypto';

/** Minimal D1 surface the vault uses (the real `D1Database` satisfies it). */
export interface VaultD1 {
  prepare(sql: string): {
    bind(...args: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      run(): Promise<unknown>;
      all<T = unknown>(): Promise<{ results: T[] }>;
    };
  };
}

export interface RegisterInput {
  signingPubkey: string;
  encryptionPubkey: string;
  /** Signature over `shippie-vault-register:v1:<signingPubkey>`. */
  sig: string;
}

export type RegisterResult = { accountId: string } | { error: 'bad-signature' };

export async function registerIdentity(db: VaultD1, input: RegisterInput): Promise<RegisterResult> {
  const message = `shippie-vault-register:v1:${input.signingPubkey}`;
  if (!(await verifySignature(input.signingPubkey, message, input.sig))) {
    return { error: 'bad-signature' };
  }
  const accountId = await accountIdFor(input.signingPubkey);
  await db
    .prepare(
      'INSERT INTO vault_identities (account_id, signing_pubkey, encryption_pubkey) VALUES (?, ?, ?) ON CONFLICT(account_id) DO NOTHING',
    )
    .bind(accountId, input.signingPubkey, input.encryptionPubkey)
    .run();
  return { accountId };
}

export interface IdentityRow {
  signingPubkey: string;
  encryptionPubkey: string;
}

export async function lookupIdentity(db: VaultD1, accountId: string): Promise<IdentityRow | null> {
  const row = await db
    .prepare('SELECT signing_pubkey, encryption_pubkey FROM vault_identities WHERE account_id = ?')
    .bind(accountId)
    .first<{ signing_pubkey: string; encryption_pubkey: string }>();
  if (!row) return null;
  return { signingPubkey: row.signing_pubkey, encryptionPubkey: row.encryption_pubkey };
}
