/**
 * Shippie Vault — anonymous, zero-knowledge backup storage.
 *
 * INVARIANT: these tables hold NO personal data. Only opaque ids (a hash of a
 * public key), public keys, ciphertext metadata, and hashed session tokens.
 * No email, name, IP, or user-agent. There is deliberately NO foreign key to
 * `users` — a vault identity is not a person Shippie can name. Enforced by
 * `lib/server/vault/schema.test.ts`.
 */
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const vaultIdentities = sqliteTable('vault_identities', {
  /** b64url(sha256(signing public key)) — the only id the server holds. */
  accountId: text('account_id').primaryKey(),
  /** ECDSA P-256 public key (raw, b64url) — verifies signature challenges. */
  signingPubkey: text('signing_pubkey').notNull(),
  /** ECDH P-256 public key (raw, b64url) — others seal to this identity. */
  encryptionPubkey: text('encryption_pubkey').notNull(),
  createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
});

export const vaultObjects = sqliteTable(
  'vault_objects',
  {
    accountId: text('account_id').notNull(),
    appSlug: text('app_slug').notNull(),
    size: integer('size').notNull(),
    contentHash: text('content_hash').notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    prevContentHash: text('prev_content_hash'),
    updatedAt: text('updated_at').default(sql`(datetime('now'))`).notNull(),
    /** Phase 3b: stable data namespace (nullable — legacy v2 rows stay account-keyed). */
    vaultDataId: text('vault_data_id'),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.appSlug] }),
    index('vault_objects_account_idx').on(t.accountId),
    index('idx_vault_objects_data_id').on(t.vaultDataId),
  ],
);

export const vaultSessions = sqliteTable(
  'vault_sessions',
  {
    /** SHA-256 of the bearer token. Plaintext token never stored. */
    tokenHash: text('token_hash').primaryKey(),
    accountId: text('account_id').notNull(),
    scope: text('scope', { mode: 'json' }).$type<string[]>().default(sql`('[]')`).notNull(),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
    lastSeenAt: text('last_seen_at'),
    expiresAt: text('expires_at').notNull(),
    revokedAt: text('revoked_at'),
  },
  (t) => [index('vault_sessions_account_idx').on(t.accountId)],
);

export const vaultTransfers = sqliteTable('vault_transfers', {
  id: text('id').primaryKey(),
  envelope: text('envelope').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

/**
 * Phase 3b: maps a stable vault_data_id namespace to 1+ factor account_ids.
 * Multiple factors (primary phrase, backup phrase) share one namespace.
 * PII-free: role is an enum ('primary'|'backup'), never a human label.
 */
export const vaultDataOwners = sqliteTable(
  'vault_data_owners',
  {
    vaultDataId: text('vault_data_id').notNull(),
    accountId: text('account_id').notNull(),
    role: text('role', { enum: ['primary', 'backup'] }).notNull(),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.vaultDataId, t.accountId] }),
    index('idx_vault_data_owners_account').on(t.accountId),
  ],
);

/**
 * Phase 3b: per-factor AES-GCM-wrapped copy of the namespace master key.
 * Server is key-blind — wrappedMk is ciphertext only (nonce‖ct, base64url).
 * PII-free: no email, name, or label columns.
 */
export const vaultKeyWraps = sqliteTable(
  'vault_key_wraps',
  {
    vaultDataId: text('vault_data_id').notNull(),
    accountId: text('account_id').notNull(),
    /** AES-GCM(wrapKey, MK): nonce‖ciphertext, base64url-encoded. Server-blind. */
    wrappedMk: text('wrapped_mk').notNull(),
    /** Algorithm identifier, e.g. 'aes-gcm-256-hkdf-sha256'. */
    alg: text('alg').notNull(),
    createdAt: text('created_at').default(sql`(datetime('now'))`).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.vaultDataId, t.accountId] }),
    index('idx_vault_key_wraps_account').on(t.accountId),
  ],
);

export type VaultIdentityRow = typeof vaultIdentities.$inferSelect;
export type NewVaultIdentityRow = typeof vaultIdentities.$inferInsert;
export type VaultObjectRow = typeof vaultObjects.$inferSelect;
export type NewVaultObjectRow = typeof vaultObjects.$inferInsert;
export type VaultSessionRow = typeof vaultSessions.$inferSelect;
export type NewVaultSessionRow = typeof vaultSessions.$inferInsert;
export type VaultTransferRow = typeof vaultTransfers.$inferSelect;
export type NewVaultTransferRow = typeof vaultTransfers.$inferInsert;
export type VaultDataOwnerRow = typeof vaultDataOwners.$inferSelect;
export type NewVaultDataOwnerRow = typeof vaultDataOwners.$inferInsert;
export type VaultKeyWrapRow = typeof vaultKeyWraps.$inferSelect;
export type NewVaultKeyWrapRow = typeof vaultKeyWraps.$inferInsert;
