-- Agent-ready API tokens for the create-artefact endpoint (W2).
--
-- A single owner-attributed bearer credential a UI form OR a future MCP tool
-- can present to mint a card via POST /api/cards. Mirrors the cli_tokens shape
-- (hashed token, never plaintext; revoke + last_used_at audit), but scoped to
-- card authoring (`cards:write`) and resolved by the unified resolveOwner().
--
-- Only the SHA-256 hash of the token is stored; the plaintext is shown once at
-- issue time. Lookups are by token_hash, so it carries its own index.

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  name TEXT,
  scopes TEXT NOT NULL DEFAULT 'cards:write',
  created_at TEXT DEFAULT (datetime('now')),
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS api_tokens_token_hash_idx ON api_tokens (token_hash);
CREATE INDEX IF NOT EXISTS api_tokens_owner_idx ON api_tokens (owner_user_id);
