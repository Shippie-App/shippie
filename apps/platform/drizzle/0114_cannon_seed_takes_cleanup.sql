-- Cannon North Bank seed cleanup.
-- Keep real/user rows intact, but replace the old high-like launch seeds with
-- a small current-event floor and hide the extra stale seed rows.

UPDATE cannon_takes
SET
  handle = 'CardiffCal',
  anon_key = 'seed',
  thread = 'MATCH',
  text = 'Cardiff for the Shield feels odd in a good way. Train tabs open already, just need the kick-off time to stop being mysterious.',
  match_id = 'cs-mci-2026-08-16',
  parent_id = NULL,
  status = 'visible',
  report_count = 0,
  up = 12,
  down = 0,
  created_at = 1782392160000
WHERE id = 'seed-1';
--> statement-breakpoint
UPDATE cannon_takes
SET
  handle = 'N5Maya',
  anon_key = 'seed',
  thread = 'SEASON',
  text = 'Coventry first under the lights would be lovely, but also exactly the sort of opener where everyone expects champions to make it boring. Please make it boring.',
  match_id = 'pl-cov-2026-08-21',
  parent_id = NULL,
  status = 'visible',
  report_count = 0,
  up = 9,
  down = 1,
  created_at = 1782391800000
WHERE id = 'seed-2';
--> statement-breakpoint
UPDATE cannon_takes
SET
  handle = 'AshburtonJules',
  anon_key = 'seed',
  thread = 'ANALYSIS',
  text = 'If the Saka extension lands before Cardiff I may become unbearable for a week. He''s the one I keep refreshing for.',
  match_id = NULL,
  parent_id = NULL,
  status = 'visible',
  report_count = 0,
  up = 7,
  down = 0,
  created_at = 1782391380000
WHERE id = 'seed-3';
--> statement-breakpoint
UPDATE cannon_takes
SET status = 'removed'
WHERE anon_key = 'seed'
  AND id IN ('seed-4', 'seed-5', 'seed-6', 'seed-7');
