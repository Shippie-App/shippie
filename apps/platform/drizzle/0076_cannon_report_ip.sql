-- The Cannon — harden the auto-hide abuse model.
-- The auto-hide decision counted DISTINCT reporters keyed on the app-issued
-- anonKey, which a fan can rotate by clearing localStorage — one actor could
-- auto-hide any take. We now record the connecting IP on each report and count
-- DISTINCT reporter_ip for the hide decision, so rotated anonKeys from one IP
-- count once. The (take_id, anon_key) primary key still enforces one report per
-- key. Existing rows get a NULL reporter_ip (they pre-date this column).
ALTER TABLE cannon_reports ADD COLUMN reporter_ip TEXT;
