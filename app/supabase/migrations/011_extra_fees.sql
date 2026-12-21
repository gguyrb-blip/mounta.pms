-- 011 — Extra fees (cleaning, service charge, parking, custom)
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Each entry: { "label": "...", "amount": 0 }
-- Examples:
--   - Airbnb cleaning fee
--   - Late check-out fee
--   - Extra bed fee
--   - "Other" (catch-all for one-off charges)
--
-- total_amount = sum(rate_lines.rate) + sum(extra_fees.amount)

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS extra_fees JSONB DEFAULT '[]'::jsonb;
