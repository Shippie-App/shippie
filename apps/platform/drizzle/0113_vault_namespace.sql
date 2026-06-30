-- Phase 3b: decouple identity from data-namespace for multi-factor recovery.
-- A vault_data_id namespace is owned by 1+ factor account_ids; each factor holds
-- a wrapped copy of the namespace master key. ADDITIVE (vault_objects.vault_data_id
-- is nullable; legacy rows stay account-keyed until lazily migrated).
CREATE TABLE IF NOT EXISTS vault_data_owners (
  vault_data_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('primary','backup')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (vault_data_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_vault_data_owners_account ON vault_data_owners (account_id);
CREATE TABLE IF NOT EXISTS vault_key_wraps (
  vault_data_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  wrapped_mk TEXT NOT NULL,
  alg TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (vault_data_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_vault_key_wraps_account ON vault_key_wraps (account_id);
ALTER TABLE vault_objects ADD COLUMN vault_data_id TEXT;
CREATE INDEX IF NOT EXISTS idx_vault_objects_data_id ON vault_objects (vault_data_id);
