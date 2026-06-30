-- 0101_drop_mode.sql
-- Live Drops need explicit persisted mode metadata so links, viewers, and
-- management UI do not infer runtime behavior from filenames alone.

ALTER TABLE drops ADD COLUMN drop_mode TEXT NOT NULL DEFAULT 'preview';
ALTER TABLE drops ADD COLUMN entry_kind TEXT NOT NULL DEFAULT 'file';

ALTER TABLE drop_versions ADD COLUMN drop_mode TEXT NOT NULL DEFAULT 'preview';
ALTER TABLE drop_versions ADD COLUMN entry_kind TEXT NOT NULL DEFAULT 'file';
