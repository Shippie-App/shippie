-- Reserve the 'drops' top-level route slug so it can't be claimed as an app slug.
-- Idempotent: safe on databases that already seeded reserved_slugs via 0039.
INSERT OR IGNORE INTO reserved_slugs (slug, reason) VALUES ('drops', 'route');
