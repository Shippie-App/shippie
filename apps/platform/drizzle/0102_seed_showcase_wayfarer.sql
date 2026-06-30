-- Seed wayfarer. — the local-first travel companion — as a public first-party
-- showcase in the marketplace. Idempotent: INSERT OR IGNORE on the unique slug,
-- then an UPDATE so re-running keeps the row in sync.

INSERT OR IGNORE INTO apps (
  id,
  slug,
  name,
  tagline,
  description,
  type,
  category,
  theme_color,
  background_color,
  source_type,
  source_kind,
  maker_id,
  visibility_scope,
  is_archived,
  latest_deploy_status,
  surface
)
SELECT
  lower(hex(randomblob(16))),
  'wayfarer',
  'wayfarer.',
  'The travel guide a friend would give you.',
  'A local-first travel companion: generate a city guide, save the places, food and tips that catch your eye, build a day-by-day trip from your saves, log expenses with live currency conversion, and share the trip with a travel partner using a six-word code. No account, no cloud — everything lives in SQLite on your device.',
  'app',
  'travel',
  '#0e0e0e',
  '#f0ede8',
  'zip',
  'static',
  users.id,
  'public',
  0,
  'success',
  'featured'
FROM users
WHERE email = 'founder@shippie.example'
LIMIT 1;
--> statement-breakpoint
UPDATE apps
SET
  name = 'wayfarer.',
  tagline = 'The travel guide a friend would give you.',
  description = 'A local-first travel companion: generate a city guide, save the places, food and tips that catch your eye, build a day-by-day trip from your saves, log expenses with live currency conversion, and share the trip with a travel partner using a six-word code. No account, no cloud — everything lives in SQLite on your device.',
  category = 'travel',
  theme_color = '#0e0e0e',
  background_color = '#f0ede8',
  visibility_scope = 'public',
  is_archived = 0,
  latest_deploy_status = 'success',
  surface = 'featured'
WHERE slug = 'wayfarer';
