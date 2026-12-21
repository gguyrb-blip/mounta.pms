-- 034 — SANN Thungsao Hostel: replace demo rooms with the REAL 12-unit inventory
-- Real layout (given by owner):
--   Dorm (2F) — mixed dorm, 10 sellable beds "1".."10" (odd = lower bunk, even = upper),
--               sold PER BED. Room price_per_night = price per bed (starts ฿350).
--   11   (3F) — Family room, sleeps 4, sold as a whole room (starts ฿1890).
--   12   (3F) — Standard room, sleeps 2, sold as a whole room (starts ฿890).
--
-- This removes the generic demo rooms 201–304 (seeded in migration 001) and the
-- 3 test walk-in bookings that reference them (SANN00005/6/7 — no child rows).
-- Prices below are STARTING values only — the owner edits them anytime from
-- Admin → Rates (per-unit price panel). Hatyai is untouched.
-- Run in: Supabase Dashboard → SQL Editor.

BEGIN;

-- 1) Release any demo locker assigned to those test bookings first, so the
--    lockers.booking_id foreign key doesn't block the delete below.
UPDATE lockers SET booking_id = NULL, status = 'available'
WHERE booking_id IN (
  SELECT b.id FROM bookings b
  JOIN rooms r ON r.id = b.room_id
  JOIN properties p ON p.id = r.property_id
  WHERE p.slug = 'thungsao'
);

-- 2) Delete the test bookings that point at the demo Thungsao rooms.
--    (Verified: only lockers referenced them — no booking_guests/cleaning_reports/etc.)
DELETE FROM bookings
WHERE room_id IN (
  SELECT r.id FROM rooms r
  JOIN properties p ON p.id = r.property_id
  WHERE p.slug = 'thungsao'
);

-- 3) Delete the demo rooms — their beds cascade (beds.room_id ON DELETE CASCADE).
DELETE FROM rooms
WHERE property_id = (SELECT id FROM properties WHERE slug = 'thungsao');

-- 4) Insert the real units with their starting per-night prices.
WITH prop AS (SELECT id FROM properties WHERE slug = 'thungsao' LIMIT 1)
INSERT INTO rooms (property_id, room_number, floor, type, capacity, price_per_night)
SELECT prop.id, r.room_number, r.floor, r.type::room_type, r.capacity, r.price
FROM prop, (VALUES
  ('Dorm', 2, 'mixed_dorm',    10, 350),   -- price = per bed / night
  ('11',   3, 'private_twin',   4, 1890),  -- Family room, whole
  ('12',   3, 'private_queen',  2, 890)    -- Standard room, whole
) AS r(room_number, floor, type, capacity, price);

-- 5) Seed the 10 dorm beds "1".."10" (odd = lower bunk, even = upper bunk).
WITH dorm AS (
  SELECT r.id FROM rooms r
  JOIN properties p ON p.id = r.property_id
  WHERE p.slug = 'thungsao' AND r.room_number = 'Dorm' LIMIT 1
)
INSERT INTO beds (room_id, bed_code, position)
SELECT dorm.id, n::text,
       (CASE WHEN n % 2 = 1 THEN 'lower' ELSE 'upper' END)::bed_position
FROM dorm, generate_series(1, 10) AS n;

-- 6) Activate the property so it appears in the admin property switcher.
UPDATE properties SET active = true WHERE slug = 'thungsao';

COMMIT;

-- Sanity check (optional — run separately):
--   SELECT room_number, type, capacity, price_per_night,
--          (SELECT count(*) FROM beds b WHERE b.room_id = r.id) AS beds
--   FROM rooms r JOIN properties p ON p.id = r.property_id
--   WHERE p.slug = 'thungsao' ORDER BY room_number;
