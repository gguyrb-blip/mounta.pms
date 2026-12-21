-- 022 — Trip.com OTA channel
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Adds Trip.com as a booking source + an iCal sync URL column on properties.
-- After running: paste the Trip.com iCal export URL in Admin → Settings.

ALTER TYPE booking_source ADD VALUE IF NOT EXISTS 'trip_com';

ALTER TABLE properties ADD COLUMN IF NOT EXISTS trip_com_ical_url TEXT;
