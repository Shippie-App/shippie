-- shippie:migration phase=backfill
-- Seed Glow (slug: glow) — the calm, local-first skincare companion — as a
-- public first-party showcase in the marketplace. Idempotent: INSERT OR IGNORE
-- on the unique slug, then an UPDATE so re-running keeps the row in sync.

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
  'glow',
  'Glow',
  'A calm, private companion for your skin.',
  'A calm, private skincare companion. Understand your skin type and goals, keep a real product shelf, scan ingredient lists for actives and irritants, build AM/PM routines with automatic conflict checks, log weekly check-ins and progress photos, and export a dermatologist prep report — offline, all local on your device. AI is opt-in and never sees your photos or private notes.',
  'app',
  'health-fitness',
  '#faf8f4',
  '#faf8f4',
  'zip',
  'static',
  users.id,
  'public',
  0,
  'success',
  'labs'
FROM users
WHERE email = 'founder@shippie.example'
LIMIT 1;
--> statement-breakpoint
UPDATE apps
SET
  name = 'Glow',
  tagline = 'A calm, private companion for your skin.',
  description = 'A calm, private skincare companion. Understand your skin type and goals, keep a real product shelf, scan ingredient lists for actives and irritants, build AM/PM routines with automatic conflict checks, log weekly check-ins and progress photos, and export a dermatologist prep report — offline, all local on your device. AI is opt-in and never sees your photos or private notes.',
  category = 'health-fitness',
  theme_color = '#faf8f4',
  background_color = '#faf8f4',
  visibility_scope = 'public',
  is_archived = 0,
  latest_deploy_status = 'success',
  surface = 'labs'
WHERE slug = 'glow';
