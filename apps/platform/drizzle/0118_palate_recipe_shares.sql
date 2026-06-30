-- Palate Explore — opt-in moderated public recipe sharing.
-- shippie:migration phase=expand
-- Three tables (mirrors the coffee_shares contract, adapted for recipes):
--   palate_recipe_shares         : the public share rows (one per anon_key+kind+client_id)
--   palate_recipe_share_reports  : one report per (share_id, anon_key); auto-hides at threshold
--   palate_recipe_share_imports  : one row per (share_id, anon_key) — idempotent import dedup
-- No Drizzle schema entry (raw-D1 tables, like coffee_shares / cannon_reports).
-- NOTE: cook_count / rating stay LOCAL on-device per spec — the server only
-- tracks import_count (how many distinct anon keys imported a recipe).

CREATE TABLE palate_recipe_shares (
  id TEXT NOT NULL,
  anon_key TEXT NOT NULL,
  handle TEXT,
  kind TEXT NOT NULL,
  client_id TEXT NOT NULL,
  title TEXT NOT NULL,
  payload TEXT NOT NULL,
  tags TEXT,
  servings INTEGER,
  status TEXT NOT NULL DEFAULT 'visible',
  report_count INTEGER NOT NULL DEFAULT 0,
  import_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (anon_key, kind, client_id)
);
--> statement-breakpoint
CREATE INDEX palate_recipe_shares_status_created_idx ON palate_recipe_shares (status, created_at DESC);
--> statement-breakpoint
CREATE INDEX palate_recipe_shares_status_imported_idx ON palate_recipe_shares (status, import_count DESC);
--> statement-breakpoint
CREATE TABLE palate_recipe_share_reports (
  share_id TEXT NOT NULL,
  anon_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  reporter_ip TEXT,
  PRIMARY KEY (share_id, anon_key)
);
--> statement-breakpoint
CREATE TABLE palate_recipe_share_imports (
  share_id TEXT NOT NULL,
  anon_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (share_id, anon_key)
);
