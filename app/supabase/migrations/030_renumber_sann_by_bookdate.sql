-- 030 — Renumber ALL bookings to SANN##### by Book Date (collision-proof)
-- Safe to re-run. Use this instead of 029 if some refs were already edited by
-- hand (it parks every ref at a temp value first, so the unique index never
-- clashes during the renumber).

-- 1) FIRST move whatever is currently in booking_ref into ota_reservation_number
--    for OTA bookings (so nothing is lost when we renumber). Only fills empty
--    ones and skips refs that are already SANN#####.
UPDATE bookings
SET ota_reservation_number = booking_ref
WHERE booking_source IN ('airbnb','booking_com','agoda','trip_com','line_oa')
  AND (ota_reservation_number IS NULL OR ota_reservation_number = '')
  AND booking_ref NOT LIKE 'SANN%';

-- 2a) Park every ref at a unique temp value (avoids transient unique clashes).
UPDATE bookings SET booking_ref = 'TMP-' || id::text;

-- 2b) Assign SANN##### in Book Date order (booked_at, then created time).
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

-- 3) Point the global counter at the current count (new bookings continue).
INSERT INTO booking_counters (source, current_value)
VALUES ('sann', (SELECT COUNT(*) FROM bookings))
ON CONFLICT (source) DO UPDATE SET current_value = EXCLUDED.current_value, updated_at = now();
