-- Reserve the standalone vault-route slugs so they can't be registered as app
-- slugs. The static /restore (sign in with a recovery phrase) and /v/[id] (QR
-- device-transfer redeem) routes already shadow them at resolution time; this
-- closes the create-path namespace gap. 0039 is already applied on remote D1,
-- so a new migration is required (editing 0039 no-ops there).
INSERT OR IGNORE INTO reserved_slugs (slug, reason) VALUES
  ('restore', 'route'),
  ('v', 'route');
