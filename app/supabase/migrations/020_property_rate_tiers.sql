-- 020 — Property rate tiers (weekday/weekend/peak) + cleaning fee for Direct bookings
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Direct (website) pricing priority per night:
--   daily_rates override  >  peak period  >  weekend (Fri/Sat)  >  weekday base
-- weekday base = channel_prices->>'direct' (existing)
--
-- cleaning_fee = flat fee added once per booking (THB)

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS rate_weekend NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS rate_peaks   JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cleaning_fee NUMERIC(10,2) NOT NULL DEFAULT 350;
