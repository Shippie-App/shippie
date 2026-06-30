-- Shippie Vault: anonymous, zero-knowledge backup storage.
-- No PII columns. No FK to users. Ciphertext lives in R2; these tables hold
-- only opaque ids, public keys, ciphertext metadata, and hashed session tokens.

CREATE TABLE IF NOT EXISTS vault_identities (
  account_id TEXT PRIMARY KEY,
  signing_pubkey TEXT NOT NULL,
  encryption_pubkey TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vault_objects (
  account_id TEXT NOT NULL,
  app_slug TEXT NOT NULL,
  size INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  prev_content_hash TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, app_slug)
);

CREATE INDEX IF NOT EXISTS vault_objects_account_idx ON vault_objects (account_id);

CREATE TABLE IF NOT EXISTS vault_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT ('[]'),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS vault_sessions_account_idx ON vault_sessions (account_id);
