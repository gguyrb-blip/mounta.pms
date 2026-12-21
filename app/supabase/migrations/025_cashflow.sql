-- 025 — Cash Flow / bank reconciliation
-- Run this in: Supabase Dashboard → SQL Editor
--
-- The bank balance is derived from three sources:
--   • payouts   (money IN — settlements from City Ledger, by statement date)
--   • expenses  (money OUT — bills paid)
--   • cash_entries (manual adjustments: opening balance, bank fees, owner
--                   draws/deposits — anything to make the balance reconcile)

CREATE TABLE IF NOT EXISTS cash_entries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  date        DATE NOT NULL,                       -- statement date
  direction   TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount      NUMERIC(12,2) NOT NULL,
  label       TEXT,                                -- e.g. ยอดยกมา / ค่าธรรมเนียม / เจ้าของถอน
  note        TEXT,
  created_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE cash_entries DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_cash_entries_prop_date ON cash_entries(property_id, date);
