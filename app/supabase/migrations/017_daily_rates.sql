-- 017 — Daily rate calendar (booking engine pricing)
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Per-date pricing for the direct booking engine. Dates without a row fall back
-- to properties.channel_prices->>'direct' (or base_price_per_night).

CREATE TABLE IF NOT EXISTS daily_rates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  date        DATE NOT NULL,
  price       NUMERIC(10,2),               -- price for this night (THB)
  min_nights  INT NOT NULL DEFAULT 1,      -- minimum stay if checking in this date
  closed      BOOLEAN NOT NULL DEFAULT false, -- blocked from direct booking
  updated_at  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (property_id, date)
);

CREATE INDEX IF NOT EXISTS idx_daily_rates_prop_date ON daily_rates(property_id, date);

-- service_role accesses via API; disable RLS
ALTER TABLE daily_rates DISABLE ROW LEVEL SECURITY;
