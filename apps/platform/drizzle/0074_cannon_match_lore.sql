-- The Cannon — Match Lore + Fan Insight.
--
-- Two structural changes, both archive-not-destroy (no DELETE anywhere):
--   1. cannon_takes.archived_at — soft-archive marker stamped at FT rollup.
--      A NULL archived_at means the take is still live in the active match
--      space; a non-NULL value means the match is "in the book" and the take's
--      voice now lives inside the lore entry. The (match_id, archived_at) index
--      backs both the live read filter and the cheap match-closed POST guard.
--   2. cannon_gauge_arc — phase-bucketed Gauge snapshots (pre/ht/ft). One row
--      per (match_id, phase), captured once at the phase edge by the ingest cron
--      via INSERT … ON CONFLICT DO NOTHING. The PRIMARY KEY is the edge guard.
ALTER TABLE cannon_takes ADD COLUMN archived_at INTEGER;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_cannon_takes_match_archived ON cannon_takes (match_id, archived_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS cannon_gauge_arc (
  match_id TEXT NOT NULL,
  phase TEXT NOT NULL,
  avg REAL,
  moods_json TEXT,
  n INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (match_id, phase)
);
