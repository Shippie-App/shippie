-- 0099_deploy_meta_snapshot.sql
-- Persist the full app-meta blob that each deploy writes to KV, so a rollback can
-- restore the ENTIRE security posture of the target version (permissions,
-- allowed_connect_domains, connection_guard, routing, visibility) — not just the
-- version number. Rebuilding meta from shippie_json alone is impossible because
-- the policy-scan-derived fields aren't recoverable from it; storing the built
-- blob is the only faithful source. Nullable: pre-existing deploys have none, and
-- rollback falls back to the legacy version-only patch for those.
ALTER TABLE deploys ADD COLUMN meta_json TEXT;
