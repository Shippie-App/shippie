-- The Cannon — shared fan-contributions store (Phase 3 backbone).
-- One table behind three contribution paths: verified match reports,
-- Vault corrections, and explain-it glossary entries. Everything lands
-- PENDING and is NEVER shown publicly until a human verifies it — honesty
-- and abuse safety by construction. The GET route returns only verified
-- rows, plus the submitter's own pending rows (so they see "under review").
CREATE TABLE IF NOT EXISTS cannon_contributions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,            -- 'match-report' | 'vault-edit' | 'glossary'
  subject_id TEXT NOT NULL,      -- matchId / codex entryId / glossary term
  anon_key TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- 'pending' | 'verified' | 'rejected'
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cannon_contrib_subject ON cannon_contributions (kind, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_cannon_contrib_anon ON cannon_contributions (anon_key, created_at);
