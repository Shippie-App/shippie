-- Coffee Explore — opt-in community bag/recipe/score sharing.
-- shippie:migration phase=expand
-- Two tables:
--   coffee_shares    : the public share rows (one per anon_key+kind+client_id)
--   coffee_share_reports : one report per (share_id, anon_key); auto-hides at threshold.
-- No Drizzle schema entry (raw-D1 table, like cannon_reports).

CREATE TABLE coffee_shares (
  id TEXT NOT NULL,
  anon_key TEXT NOT NULL,
  handle TEXT,
  kind TEXT NOT NULL,
  client_id TEXT NOT NULL,
  title TEXT NOT NULL,
  process TEXT,
  origin TEXT,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible',
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (anon_key, kind, client_id)
);
--> statement-breakpoint
CREATE INDEX coffee_shares_process_idx ON coffee_shares (process);
--> statement-breakpoint
CREATE INDEX coffee_shares_origin_idx ON coffee_shares (origin);
--> statement-breakpoint
CREATE INDEX coffee_shares_status_created_idx ON coffee_shares (status, created_at DESC);
--> statement-breakpoint
CREATE TABLE coffee_share_reports (
  share_id TEXT NOT NULL,
  anon_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  reporter_ip TEXT,
  PRIMARY KEY (share_id, anon_key)
);
