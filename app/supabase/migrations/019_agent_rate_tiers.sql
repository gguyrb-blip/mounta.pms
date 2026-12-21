-- 019 — Agent net rate tiers: weekend + peak periods
-- Run this in: Supabase Dashboard → SQL Editor
--
-- net_rate          (already exists) = weekday/base net rate
-- net_rate_weekend  = Fri & Sat nights (falls back to net_rate if null)
-- net_rate_peaks    = [{ from, to, rate, label }] — overrides weekday/weekend on those dates

ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS net_rate_weekend NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS net_rate_peaks   JSONB NOT NULL DEFAULT '[]'::jsonb;
