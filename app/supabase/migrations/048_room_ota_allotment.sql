-- 048 — OTA bed allotment for dorms (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Closes the dorm overbooking hole left by iCal. A room-type calendar is
-- all-or-nothing: it can say "closed", never "3 beds left". So exporting a block
-- only at 10/10 sold lets Booking.com keep selling its own allotment on top of
-- our direct sales — 8 sold direct + 10 sold on BCom = 18 guests, 10 beds.
--
-- ota_allotment = how many beds the OTAs are allowed to sell. The export now
-- blocks the night as soon as free beds drop to that number, so whenever the
-- feed is OPEN there are strictly more free beds than the OTAs can possibly
-- sell. Set the SAME number as "rooms to sell" in the OTA extranet and
-- overbooking becomes impossible, sync lag included.
--
--   ota_allotment = 3, 10 beds → feed closes at 3 free; BCom can sell ≤ 3 → safe
--   ota_allotment = 0 or NULL  → previous behaviour (block only when 10/10 sold)
--
-- Only meaningful for dorms. Private rooms are one sellable unit, so the
-- all-or-nothing block is already exact.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS ota_allotment integer;

COMMENT ON COLUMN rooms.ota_allotment IS
  'Dorm only: beds the OTAs may sell. The iCal export blocks the night once free beds <= this. Must match the OTA extranet allotment.';
