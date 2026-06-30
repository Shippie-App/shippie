-- 0091_csp_reports
-- Persist Content-Security-Policy violation reports posted to /api/csp-report.
--
-- A CSP violation on a hardened Drop sandbox is a high-value abuse signal: it
-- usually means an artefact tried to do something the policy forbids (e.g. an
-- exfiltration fetch hitting `connect-src`). Until now these were only written
-- to Workers tail and lost. We persist a compact, METADATA-ONLY row per
-- violation so the Admin -> Safety view can surface spikes. We never store any
-- request body / drop content — only the directive that fired and the URIs.
CREATE TABLE IF NOT EXISTS csp_reports (
  id TEXT PRIMARY KEY,
  document_uri TEXT,
  blocked_uri TEXT,
  violated_directive TEXT,
  drop_id TEXT,
  reporter_ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS csp_reports_created_idx ON csp_reports (created_at);
CREATE INDEX IF NOT EXISTS csp_reports_document_idx ON csp_reports (document_uri);
