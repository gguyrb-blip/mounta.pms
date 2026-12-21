-- 037 — Guest Folio / Cashier (Phase 1)
-- Run this in: Supabase Dashboard → SQL Editor
--
-- A per-booking running statement (folio). Two kinds of line:
--   • charge      — room rate (posted nightly by night audit, Phase 2) + extra
--                   services (early check-in, extra bed, minibar, …)
--   • settlement  — how a charge/balance is paid: cash · bank_transfer (slip) ·
--                   city_ledger (OTA — collected from the channel later) · other
-- Folio balance = Σ charges − Σ settlements. Checkout will be gated on balance 0
-- (Phase 3). Cash/bank settlements also create a cash_entries row (Cash Flow).
CREATE TABLE IF NOT EXISTS folio_transactions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id    UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  property_id   UUID REFERENCES properties(id) ON DELETE SET NULL,
  posted_date   DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok')::date),
  kind          TEXT NOT NULL CHECK (kind IN ('charge','settlement')),
  type          TEXT NOT NULL,           -- charge: room|early_checkin|late_checkout|extra_bed|extra_person|minibar|laundry|damage|misc
                                         -- settlement: cash|bank_transfer|city_ledger|other
  description   TEXT,
  amount        NUMERIC(12,2) NOT NULL CHECK (amount >= 0),  -- always positive; kind decides debit/credit
  slip_url      TEXT,                    -- settlement slip (receipts bucket path)
  note          TEXT,
  cash_entry_id UUID REFERENCES cash_entries(id) ON DELETE SET NULL,  -- the Cash Flow row for cash/bank settlements
  ref           TEXT,                    -- night-audit idempotency key, e.g. 'room:2026-07-11'
  created_by    TEXT,
  created_at    TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE folio_transactions DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_folio_booking ON folio_transactions(booking_id);
-- one auto-posted room charge per booking per business date (night audit safety)
CREATE UNIQUE INDEX IF NOT EXISTS uq_folio_room_night ON folio_transactions(booking_id, ref) WHERE ref IS NOT NULL;
