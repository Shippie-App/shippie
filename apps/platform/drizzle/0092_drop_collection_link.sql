-- 0092_drop_collection_link.sql
-- A "collecting" Drop binds to a sealed collection. The collector public key is
-- stored so respondents can encrypt to the creator; the private key is NEVER
-- stored (held client-side by the creator). Board mode stores the group public
-- key here too (its private key rides in the invite link).
--
-- NOTE: `drops.collection_id` is already added by 0088_artefact_templates.sql
-- (line 72), so this migration only adds the public-key column + the index.
-- Re-adding collection_id here would fail with "duplicate column name".
ALTER TABLE drops ADD COLUMN collector_public_key_b64 TEXT;
CREATE INDEX IF NOT EXISTS drops_collection_idx ON drops(collection_id);
