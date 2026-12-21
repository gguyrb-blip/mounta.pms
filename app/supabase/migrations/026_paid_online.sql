-- 026 — "Paid online" payment status
-- For OTA / Agent bookings the guest pays the channel up-front, but the money is
-- not in our bank until we collect it on the City Ledger. "paid_online" makes
-- that explicit (instead of "pending", which looks like the guest never paid).
--
-- NOTE: ALTER TYPE ... ADD VALUE must be committed before the value can be used.
-- Run this statement on its own FIRST, then run the backfill block below.

ALTER TYPE payment_status ADD VALUE IF NOT EXISTS 'paid_online';

-- ─── After the statement above has run, run this separately ───
-- Existing OTA/Agent receivables → mark as paid online (guest already paid).
-- UPDATE bookings SET payment_status = 'paid_online'
-- WHERE booking_source IN ('airbnb','booking_com','agoda','trip_com','travel_agent')
--   AND payment_status = 'pending';
