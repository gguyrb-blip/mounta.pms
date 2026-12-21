-- 008 — Booked date for Book Window reporting
-- Run this in: Supabase Dashboard → SQL Editor

-- ─── Add booked_at column ─────────────────────────────────────────────
-- "booked_at" = the actual date the guest made the reservation
-- (≠ created_at, which is when we recorded it in our system).
-- For OTA imports, staff can manually set this from the OTA dashboard.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS booked_at DATE;

-- ─── Backfill existing rows from created_at ──────────────────────────
UPDATE bookings
SET booked_at = created_at::date
WHERE booked_at IS NULL;

-- ─── Index for reporting queries ─────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_bookings_booked_at ON bookings(booked_at);
