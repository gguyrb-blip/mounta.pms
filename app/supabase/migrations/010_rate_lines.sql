-- 010 — Per-night price breakdown
-- Run this in: Supabase Dashboard → SQL Editor
--
-- rate_lines is an array of { date, rate } objects, one per booked night.
-- This lets us charge different rates for weekends, holidays, peak season, etc.
--
-- Example:
--   [
--     { "date": "2026-08-29", "rate": 5000 },   -- Saturday (weekend)
--     { "date": "2026-08-30", "rate": 4500 }    -- Sunday
--   ]
--
-- The booking's total_amount stays as the source of truth for billing,
-- but rate_lines provides the per-night detail.

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS rate_lines JSONB DEFAULT '[]'::jsonb;

-- Backfill existing bookings: distribute total_amount evenly across nights
-- Only for bookings with valid dates & total amount
UPDATE bookings b
SET rate_lines = (
  SELECT jsonb_agg(
    jsonb_build_object(
      'date', to_char(d::date, 'YYYY-MM-DD'),
      'rate', ROUND(b.total_amount / GREATEST(b.nights, 1), 2)
    )
    ORDER BY d
  )
  FROM generate_series(b.check_in_date::date, (b.check_out_date::date - INTERVAL '1 day')::date, INTERVAL '1 day') d
)
WHERE (rate_lines IS NULL OR rate_lines = '[]'::jsonb)
  AND b.check_in_date IS NOT NULL
  AND b.check_out_date IS NOT NULL
  AND b.check_out_date > b.check_in_date;
