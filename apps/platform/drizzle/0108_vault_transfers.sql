-- One-time sealed device-transfer envelopes, moved from KV to D1 so the consume
-- is atomically one-time: DELETE ... RETURNING hands the row to exactly one
-- caller even under a concurrent double-redeem. Server-blind — `envelope` is
-- ciphertext; the decrypt key rides in the URL fragment, never on the server.
CREATE TABLE IF NOT EXISTS vault_transfers (
  id TEXT PRIMARY KEY,
  envelope TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vault_transfers_expires_at ON vault_transfers (expires_at);
