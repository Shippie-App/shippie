-- 2026-06-25: Palate recipe remix studio — update marketplace description + tagline.
-- Palate has been refactored from a baker's kitchen instrument panel into a
-- local-first recipe remix studio with capture, deterministic/AI remix,
-- version lineage, cook mode, meal planner, and vault backup.
UPDATE apps
SET
  description = 'A local-first recipe remix studio. Capture, scale, and riff on any recipe — dietary constraints, AI chef, meal planner, cook mode. Offline, all local.',
  tagline = 'Capture. Remix. Plan. Cook.',
  updated_at = datetime('now')
WHERE slug = 'palate';
