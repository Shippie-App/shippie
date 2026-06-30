-- 0094_drops_canonical.sql — authoritative, idempotent CREATE for the Drops core.
--
-- WHY: until now the only in-tree `CREATE TABLE ... drops` was a defensive
-- IF-NOT-EXISTS copy buried in 0088_artefact_templates.sql (so 0088's ALTER had
-- a table to target on clean main), and `drop_versions` had NO in-tree CREATE at
-- all — it lived only in src/lib/server/db/schema/drops.ts (decorative until the
-- barrel exported it). A fresh D1 and prod therefore converged only by accident.
--
-- This migration is the single source of truth. It is fully idempotent
-- (CREATE TABLE / INDEX IF NOT EXISTS), so it is a no-op on prod (the tables
-- already exist with this exact shape) and reproduces them on a fresh DB.
--
-- The `drops` shape folds in the two columns that prod acquired via later ALTERs
-- (collection_id from 0088 line 72, collector_public_key_b64 from 0092) so a
-- fresh DB lands the final shape in one statement. Mirrors
-- src/lib/server/db/schema/drops.ts exactly (drops + drop_versions). The
-- drop_reports table is owned by 0070_drop_reports.sql and is not repeated here.

CREATE TABLE IF NOT EXISTS drops (
  id TEXT PRIMARY KEY,
  artifact_kind TEXT NOT NULL DEFAULT 'drop',
  privacy TEXT NOT NULL DEFAULT 'shareable',
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'api',
  state TEXT NOT NULL DEFAULT 'live',
  title TEXT,
  entry_path TEXT NOT NULL DEFAULT 'index.html',
  active_version_id TEXT,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  file_count INTEGER NOT NULL DEFAULT 0,
  mime_summary TEXT NOT NULL DEFAULT ('{}'),
  scan_status TEXT NOT NULL DEFAULT 'pending',
  scan_summary TEXT NOT NULL DEFAULT ('{}'),
  delete_token_hash TEXT,
  ip_hash TEXT,
  expires_at TEXT NOT NULL,
  deleted_at TEXT,
  suspended_at TEXT,
  suspension_reason TEXT,
  collection_id TEXT,
  collector_public_key_b64 TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS drops_owner_created_idx ON drops (owner_user_id, created_at);
CREATE INDEX IF NOT EXISTS drops_ip_created_idx ON drops (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS drops_state_expires_idx ON drops (state, expires_at);
CREATE INDEX IF NOT EXISTS drops_collection_idx ON drops (collection_id);

CREATE TABLE IF NOT EXISTS drop_versions (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL REFERENCES drops(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  storage_prefix TEXT NOT NULL,
  entry_path TEXT NOT NULL DEFAULT 'index.html',
  total_bytes INTEGER NOT NULL DEFAULT 0,
  file_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS drop_versions_drop_version_idx ON drop_versions (drop_id, version_number);
CREATE INDEX IF NOT EXISTS drop_versions_drop_idx ON drop_versions (drop_id, version_number);
