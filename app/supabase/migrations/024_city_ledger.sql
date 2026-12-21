-- 024 — City Ledger (OTA receivables) + per-booking expenses
-- Run this in: Supabase Dashboard → SQL Editor

-- Expenses can be tied to a booking (per-booking direct cost, e.g. laundry /
-- cleaning) or left null (central overhead, e.g. water / electricity / rent).
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS booking_id  UUID REFERENCES bookings(id) ON DELETE SET NULL;
-- Optional receipt image/PDF (storage path in the private 'receipts' bucket).
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_url TEXT;

-- ─── Private storage bucket for expense receipts (bills) ───────────────
-- Private — accessed only through staff-auth API routes (service_role).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'receipts', 'receipts', FALSE,
  10485760,                                            -- 10 MB max per file
  ARRAY['image/jpeg', 'image/png', 'image/heic', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "receipt_service_select" ON storage.objects;
DROP POLICY IF EXISTS "receipt_service_insert" ON storage.objects;
DROP POLICY IF EXISTS "receipt_service_delete" ON storage.objects;
CREATE POLICY "receipt_service_select" ON storage.objects
  FOR SELECT USING (bucket_id = 'receipts' AND auth.role() = 'service_role');
CREATE POLICY "receipt_service_insert" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'receipts' AND auth.role() = 'service_role');
CREATE POLICY "receipt_service_delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'receipts' AND auth.role() = 'service_role');

-- Settlement payouts — one bank transfer from an OTA that clears many bookings.
CREATE TABLE IF NOT EXISTS payouts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  UUID REFERENCES properties(id) ON DELETE SET NULL,
  source       TEXT,                          -- airbnb | booking_com | trip_com | ...
  payout_date  DATE NOT NULL,
  amount       NUMERIC(12,2) NOT NULL,         -- total received in the bank
  reference    TEXT,
  note         TEXT,
  created_at   TIMESTAMPTZ DEFAULT now()
);

-- Mark a booking as settled (cleared from City Ledger) against a payout.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payout_id  UUID REFERENCES payouts(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ;

ALTER TABLE payouts DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_payouts_property_date ON payouts(property_id, payout_date);
CREATE INDEX IF NOT EXISTS idx_expenses_booking ON expenses(booking_id);
