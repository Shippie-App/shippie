-- Seed Fermentation — the live fermentation cockpit — as a public first-party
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
  'fermentation',
  'Fermentation',
  'A live cockpit for every ferment in your kitchen.',
  'A live fermentation cockpit for bread, beer, pickles, kombucha, yoghurt, and long-running kitchen experiments. Track active batches on one timeline, see what needs attention now, watch temperature reshape the schedule, run baker''s-percentage / DDT / brine / ABV / Q10 calculators, and log every observation — offline, all local on your device.',
  'app',
  'food-drink',
  '#c76b2a',
  '#f4efe4',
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
  name = 'Fermentation',
  tagline = 'A live cockpit for every ferment in your kitchen.',
  description = 'A live fermentation cockpit for bread, beer, pickles, kombucha, yoghurt, and long-running kitchen experiments. Track active batches on one timeline, see what needs attention now, watch temperature reshape the schedule, run baker''s-percentage / DDT / brine / ABV / Q10 calculators, and log every observation — offline, all local on your device.',
  category = 'food-drink',
  theme_color = '#c76b2a',
  background_color = '#f4efe4',
  visibility_scope = 'public',
  is_archived = 0,
  latest_deploy_status = 'success',
  surface = 'featured'
WHERE slug = 'fermentation';
