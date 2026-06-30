-- 0098_app_visits.sql
-- Anonymous, privacy-preserving per-app visitor insight.
--
-- One row per (app, day, device_class, browser_class, visitor_hash). The hash is
-- a daily-salted, per-app SHA-256 of coarse request inputs (IP + user-agent) that
-- are NEVER stored raw — so there is no PII, no cross-day linkage (the salt
-- rotates every UTC day and is derived from a server secret), and no cross-app
-- linkage (the slug is mixed into the hash). COUNT(DISTINCT visitor_hash) per day
-- = unique visitors. INSERT OR IGNORE makes same-day repeat visits a no-op, so
-- storage is bounded by uniques. Swept by the retention cron via created_at.
CREATE TABLE IF NOT EXISTS app_visits_daily (
  app_id        TEXT NOT NULL,
  day           TEXT NOT NULL,
  device_class  TEXT NOT NULL,
  browser_class TEXT NOT NULL,
  visitor_hash  TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (app_id, day, device_class, browser_class, visitor_hash)
);

CREATE INDEX IF NOT EXISTS app_visits_daily_app_day_idx ON app_visits_daily (app_id, day);
CREATE INDEX IF NOT EXISTS app_visits_daily_created_idx ON app_visits_daily (created_at);
