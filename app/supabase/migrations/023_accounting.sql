-- 023 — Accounting / P&L
-- Run this in: Supabase Dashboard → SQL Editor
--
-- net_amount = the amount the property actually receives for a booking
--   (after OTA commission). Falls back to total_amount when not set.
-- expenses    = simple expense ledger by category.

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS net_amount NUMERIC(10,2);

CREATE TABLE IF NOT EXISTS expenses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  UUID REFERENCES properties(id) ON DELETE SET NULL,
  date         DATE NOT NULL,
  category     TEXT NOT NULL,   -- water | electricity | rent | laundry | supply_amenity | maintenance | other
  amount       NUMERIC(10,2) NOT NULL,
  vendor       TEXT,
  note         TEXT,
  created_by   UUID,
  created_at   TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
CREATE INDEX IF NOT EXISTS idx_expenses_property_date ON expenses(property_id, date);

-- service_role accesses via API; RLS off
ALTER TABLE expenses DISABLE ROW LEVEL SECURITY;
