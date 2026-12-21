-- 009 — Per-channel pricing
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Different OTAs / channels have different rates because of:
--   • Commission (Airbnb 3%, Booking.com 15%, Agoda 15-20%)
--   • Net rate (TA contracts)
--   • Walk-in / direct discounts
--
-- Stored as JSONB { "<channel>": <price_per_night> }
-- Falls back to properties.base_price_per_night when not set.

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS channel_prices JSONB DEFAULT '{}'::jsonb;

-- Seed Hatyai with base_price for all channels so the user can edit them
UPDATE properties
SET channel_prices = jsonb_build_object(
  'direct',       base_price_per_night,
  'walk_in',      base_price_per_night,
  'airbnb',       base_price_per_night,
  'booking_com',  base_price_per_night,
  'agoda',        base_price_per_night,
  'line_oa',      base_price_per_night,
  'travel_agent', base_price_per_night
)
WHERE channel_prices = '{}'::jsonb OR channel_prices IS NULL;
