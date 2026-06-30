-- Sealed-collection backbone (Phase A — pragmatic).
--
-- A collection is a write-only inbox: many anonymous/pseudonymous submitters
-- write one OPAQUE blob each, and only the collector (read token or owner) can
-- read them back. The blob is agnostic to plaintext-JSON (pragmatic) vs
-- ciphertext (sealed) — the encryption layer is added on top by another track.
--
-- Mirrors the Drops table patterns: hashed access token, ip-hash rate-limit
-- inputs, state/expiry lifecycle, and a moderation/kill-switch via `state`.

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,
  kind TEXT NOT NULL,
  read_token_hash TEXT NOT NULL,
  opens_at TEXT,
  closes_at TEXT,
  expires_at TEXT NOT NULL,
  max_per_submitter INTEGER DEFAULT 1,
  max_total INTEGER,
  state TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS collections_owner_created_idx ON collections (owner_user_id, created_at);
CREATE INDEX IF NOT EXISTS collections_state_expires_idx ON collections (state, expires_at);

CREATE TABLE IF NOT EXISTS collection_submissions (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  blob TEXT NOT NULL,
  submitter_hash TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS collection_submissions_collection_idx ON collection_submissions (collection_id);
CREATE INDEX IF NOT EXISTS collection_submissions_created_idx ON collection_submissions (created_at);
