-- Reserve the standalone collect-route slugs so they can't be registered as app
-- slugs. The static /f and /b routes already shadow them at resolution time;
-- this closes the create-path namespace gap. 0039 is already applied on remote
-- D1, so a new migration is required (editing 0039 no-ops there).
INSERT OR IGNORE INTO reserved_slugs (slug, reason) VALUES
  ('f', 'route'),
  ('b', 'route');
