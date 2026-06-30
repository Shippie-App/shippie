-- The Cannon — claimed unique North Bank handles.
-- A fan can change their anonymous name and keep it; identity stays the
-- app-issued anonKey, this records the name that key has claimed. The UNIQUE
-- index on the lowercased handle guarantees no two keys hold the same name.
-- (Restored to the repo: this was applied to prod but the file was never
--  committed — IF NOT EXISTS makes a fresh/CI apply safe; prod already has it.)
CREATE TABLE IF NOT EXISTS cannon_handles (
  anon_key     TEXT PRIMARY KEY,
  handle       TEXT NOT NULL,
  handle_lower TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cannon_handles_lower ON cannon_handles (handle_lower);
