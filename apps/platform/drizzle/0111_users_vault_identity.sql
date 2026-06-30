-- Phase 1 account model: vault identity + recovery + anonymous flag + admin device version.
-- ADDITIVE ONLY — no table rebuild. Per 0096, rebuilding live prod `users` to change
-- constraints is high-risk and avoided (D1 doesn't reliably enforce FKs; a rebuild fails the
-- local FK-defer). `email` STAYS NOT NULL; anonymous phrase accounts use a synthetic unique
-- `vault:<account_id>` email (set in createAnonymousUser, Task 2), flagged by is_anonymous.
ALTER TABLE users ADD COLUMN vault_account_id TEXT;
ALTER TABLE users ADD COLUMN recovery_account_id TEXT;
ALTER TABLE users ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN admin_device_version INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_vault_account_id ON users(vault_account_id) WHERE vault_account_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_recovery_account_id ON users(recovery_account_id) WHERE recovery_account_id IS NOT NULL;
