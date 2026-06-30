-- AI cost + usage capture. router.ts already writes these (recordUsage /
-- recordAiSourceEvent) and reads ai_usage_events for per-route daily budget
-- caps; without the tables those inserts silently no-op and cost data is lost.
CREATE TABLE IF NOT EXISTS ai_usage_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  app_slug TEXT,
  feature_key TEXT,
  task_key TEXT,
  route_key TEXT,
  provider_id TEXT,
  model_id TEXT,
  prompt_version TEXT,
  status TEXT,
  input_tokens_est INTEGER,
  output_tokens_est INTEGER,
  estimated_usd REAL,
  latency_ms INTEGER,
  cache_hit INTEGER,
  retry_count INTEGER,
  input_hash TEXT,
  output_hash TEXT,
  trace_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_route_day ON ai_usage_events (route_key, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_events (created_at);
CREATE TABLE IF NOT EXISTS ai_source_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  app_slug TEXT,
  source_kind TEXT,
  source_name TEXT,
  url_hash TEXT,
  status TEXT,
  items_seen INTEGER,
  items_new INTEGER,
  latency_ms INTEGER,
  estimated_usd REAL
);
CREATE INDEX IF NOT EXISTS idx_ai_source_created ON ai_source_events (created_at);
