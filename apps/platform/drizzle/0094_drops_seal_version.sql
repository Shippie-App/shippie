-- 0094_drops_seal_version.sql
-- New Drops are sealed-from-Shippie (seal_version=2): the R2 object is ciphertext,
-- content is decrypted client-side. Legacy rows stay seal_version=1 and serve via
-- the existing path until they expire. format_group + mime carry the (non-secret)
-- render metadata the universal loader needs to pick a viewer.
ALTER TABLE drops ADD COLUMN seal_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE drops ADD COLUMN format_group TEXT;
ALTER TABLE drops ADD COLUMN mime TEXT;
