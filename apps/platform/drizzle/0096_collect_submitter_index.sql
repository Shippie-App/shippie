-- Task 4.1 (controller-adjusted): additive index for the collect submitter
-- rate-limit / per-collection count queries.
--
-- DEVIATION FROM BRIEF: the brief asked for an index on
-- (collection_id, submitter_id). The real `collection_submissions` table has
-- NO `submitter_id` column — submitters are tracked by `submitter_hash`
-- (an ip-hash; see collections.ts + collections/service.ts). The unindexed hot
-- queries are:
--   * checkCollectionRateLimit — `WHERE submitter_hash = ? AND created_at >= ?`
--   * countSubmissions(per-submitter) — `WHERE collection_id = ? AND submitter_hash = ?`
-- So the correct additive index covers (collection_id, submitter_hash); a second
-- index on (submitter_hash, created_at) serves the cross-collection rate-limit
-- window. `collection_submissions_collection_idx` (collection_id) already exists.
--
-- The brief's table-rebuild ON DELETE CASCADE work is intentionally NOT done:
-- there is no `PRAGMA foreign_keys=ON` anywhere in the codebase and Cloudflare
-- D1 does not reliably enforce FK constraints, so a DB-level cascade would
-- silently never fire. The cascade is implemented at the APPLICATION level in
-- src/lib/server/account/erase.ts (and the existing per-entity teardown helpers)
-- instead. Rebuilding live prod tables (drops/collections/collection_submissions)
-- to add non-enforcing FKs is high-risk for zero benefit.
CREATE INDEX IF NOT EXISTS idx_collection_submissions_submitter
  ON collection_submissions(collection_id, submitter_hash);

CREATE INDEX IF NOT EXISTS idx_collection_submissions_submitter_created
  ON collection_submissions(submitter_hash, created_at);
