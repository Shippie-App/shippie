-- The Cannon — single-level replies ("Add to this").
-- A reply sets parent_id to a TOP-LEVEL take (one whose parent_id IS NULL).
-- The route enforces single-level; this stores the link + indexes reads.
ALTER TABLE cannon_takes ADD COLUMN parent_id TEXT;
CREATE INDEX IF NOT EXISTS idx_cannon_takes_parent ON cannon_takes (parent_id, created_at);
