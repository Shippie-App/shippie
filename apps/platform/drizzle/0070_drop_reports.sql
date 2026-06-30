CREATE TABLE IF NOT EXISTS drop_reports (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT,
  reporter_ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS drop_reports_status_idx ON drop_reports(status, created_at);
CREATE INDEX IF NOT EXISTS drop_reports_drop_idx ON drop_reports(drop_id);
