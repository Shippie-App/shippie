-- Artefact templates (Drops platform W1 — templates-as-data).
--
-- A template is a reusable, admin-curated artefact blueprint: HTML with named
-- fillable tokens declared in `fields_json` ([{name,label,type,required}]).
-- The create-artefact track renders a template + field values into a Drop, so a
-- malicious template must never ship a stored-XSS / exfiltration / phishing page
-- — the templates service runs BOTH the local-tool-policy and security scans on
-- `html` before any create/update.
--
-- Lifecycle mirrors the rest of the platform: `state` ('draft'|'published'|
-- 'retired') is the publish/kill switch, `version` bumps on every update, and
-- (category, state) is indexed for the admin grouped list + catalog reads.
--
-- Idempotent CREATE (IF NOT EXISTS) matches 0087_collections.

CREATE TABLE IF NOT EXISTS artefact_templates (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT,
  kind TEXT NOT NULL DEFAULT 'card',
  html TEXT NOT NULL,
  fields_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS artefact_templates_category_state_idx ON artefact_templates (category, state);

-- Link a Drop back to the collection it was created from (nullable; set later
-- by the create-artefact path). The admin oversight view joins drops on this.
--
-- The base `drops` table is created by the drops track (not by an in-tree
-- migration on this branch), so we IF-NOT-EXISTS it here first — a no-op where
-- it already exists (prod), and the missing DDL where it doesn't (clean main),
-- so the ALTER below always has a table to target. Shape mirrors
-- src/lib/server/db/schema/drops.ts exactly.
CREATE TABLE IF NOT EXISTS drops (
  id TEXT PRIMARY KEY,
  artifact_kind TEXT NOT NULL DEFAULT 'drop',
  privacy TEXT NOT NULL DEFAULT 'shareable',
  owner_user_id TEXT,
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
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS drops_owner_created_idx ON drops (owner_user_id, created_at);
CREATE INDEX IF NOT EXISTS drops_ip_created_idx ON drops (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS drops_state_expires_idx ON drops (state, expires_at);

-- SQLite has no `ADD COLUMN IF NOT EXISTS`; the bare ALTER is the repo idiom
-- (Wrangler tracks applied migrations BY FILENAME, so 0088 runs exactly once
-- per database). On prod the column is added to the existing drops table.
ALTER TABLE drops ADD COLUMN collection_id TEXT;
