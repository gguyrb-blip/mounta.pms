-- 029 — Renumber every booking to SANN##### + move OTA codes to their own field
-- Run ONCE in Supabase SQL Editor, AFTER migration 028.
-- Requires booking_counters / next_booking_counter from migration 012.

-- 1) Preserve the OTA's own reservation code (manually keyed into booking_ref)
--    into the dedicated field, before we renumber. Skips our auto BK- codes.
UPDATE bookings
SET ota_reservation_number = booking_ref
WHERE booking_source IN ('airbnb','booking_com','agoda','trip_com','line_oa')
  AND (ota_reservation_number IS NULL OR ota_reservation_number = '')
  AND booking_ref NOT LIKE 'BK-%';

-- 2) Renumber EVERY booking to SANN##### in chronological order
--    (by reservation date, then created time). SANN prefix never collides
--    with old refs (D-/TA-/W-/BK-/OTA codes), so the unique index is safe.
WITH ordered AS (
  SELECT id, ROW_NUMBER() OVER (
    ORDER BY COALESCE(booked_at, created_at::date), created_at, id
  ) AS rn
  FROM bookings
)
UPDATE bookings b
SET booking_ref = 'SANN' || LPAD(o.rn::text, 5, '0')
FROM ordered o
WHERE b.id = o.id;

-- 3) Point the global SANN counter at the current count so new bookings
--    continue the sequence (next = SANN<count+1>).
INSERT INTO booking_counters (source, current_value)
VALUES ('sann', (SELECT COUNT(*) FROM bookings))
ON CONFLICT (source) DO UPDATE SET current_value = EXCLUDED.current_value, updated_at = now();
