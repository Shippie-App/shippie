-- Reserve the /ship top-level route slug so it cannot be claimed as an app slug.
-- 0039 and 0086 are already applied in production, so this follow-up migration
-- closes the namespace gap introduced by moving the Drops UI to Ship.
INSERT OR IGNORE INTO reserved_slugs (slug, reason) VALUES ('ship', 'route');
