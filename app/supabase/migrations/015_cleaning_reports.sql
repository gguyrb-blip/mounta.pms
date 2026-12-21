-- 015 — Cleaning supply reports submitted by housekeepers each turnover
-- Run this in: Supabase Dashboard → SQL Editor

CREATE TABLE IF NOT EXISTS cleaning_reports (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id      UUID REFERENCES properties(id) ON DELETE SET NULL,
  housekeeper_id   UUID REFERENCES housekeepers(id) ON DELETE SET NULL,
  housekeeper_name TEXT,
  report_date      DATE NOT NULL DEFAULT current_date,
  -- counted supplies: { trash_bags, tissue_box_refill, tissue_pack_used,
  --                     tissue_roll, bed_sheets, pillowcases, bath_towels, foot_towels }
  supplies         JSONB NOT NULL DEFAULT '{}'::jsonb,
  otteri_cost      NUMERIC(10,2),
  notes            TEXT,
  created_at       TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cleaning_reports_property ON cleaning_reports(property_id, report_date DESC);
CREATE INDEX IF NOT EXISTS idx_cleaning_reports_created  ON cleaning_reports(created_at DESC);

-- service_role accesses via API; disable RLS
ALTER TABLE cleaning_reports DISABLE ROW LEVEL SECURITY;
