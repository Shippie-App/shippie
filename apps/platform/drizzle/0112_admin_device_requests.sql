CREATE TABLE IF NOT EXISTS shippie_admin_device_requests (
  request_id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  new_marker TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at INTEGER NOT NULL,
  approved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_device_requests_code ON shippie_admin_device_requests (code);
