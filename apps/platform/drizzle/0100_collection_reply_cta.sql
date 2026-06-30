-- 0100_collection_reply_cta.sql
-- Optional per-collection label for the served Drop's reply bar (e.g. "RSVP →").
-- Null → the loader's emoji-free default "Reply →". Nullable, backward-compatible.
ALTER TABLE collections ADD COLUMN reply_cta TEXT;
