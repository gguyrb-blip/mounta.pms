-- 004 — Brand contact channels + house rules content
-- Run this in: Supabase Dashboard → SQL Editor

-- ─── Add brand contact channels per property ──────────────────────────
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS line_id          TEXT,
  ADD COLUMN IF NOT EXISTS email            TEXT,
  ADD COLUMN IF NOT EXISTS website          TEXT,
  ADD COLUMN IF NOT EXISTS instagram        TEXT,
  ADD COLUMN IF NOT EXISTS check_in_time    TEXT DEFAULT '15:00',
  ADD COLUMN IF NOT EXISTS check_out_time   TEXT DEFAULT '12:00',
  ADD COLUMN IF NOT EXISTS quiet_hours_from TEXT DEFAULT '22:00',
  ADD COLUMN IF NOT EXISTS quiet_hours_to   TEXT DEFAULT '08:00';

-- ─── Update Hatyai with real values from House Rules PDF ──────────────
UPDATE properties SET
  line_id          = '@245qdfzu',
  email            = 'sannascent.co@gmail.com',
  website          = 'sannstay.com',
  instagram        = '@sannstayhatyai',
  check_in_time    = '15:00',
  check_out_time   = '12:00',
  quiet_hours_from = '22:00',
  quiet_hours_to   = '08:00'
WHERE slug = 'hatyai';

-- Sanity check: also set for Thungsao when activated later
UPDATE properties SET
  line_id          = COALESCE(line_id, '@245qdfzu'),
  email            = COALESCE(email, 'sannascent.co@gmail.com'),
  website          = COALESCE(website, 'sannstay.com')
WHERE slug = 'thungsao';
