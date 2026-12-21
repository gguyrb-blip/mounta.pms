-- 055 — Key box number, separate from the room's name (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- The check-in screen told the guest to "open key box no. Double Room with
-- Private Bathroom", because the box number was read from rooms.room_number —
-- which used to be "11" / "12" but is now a descriptive name.
--
-- Dorm beds already carry their own number (beds.bed_code = 101…110, matching
-- the boxes on the wall). Private rooms now get the same: an explicit box
-- number, editable in Admin → Rooms.

alter table public.rooms
  add column if not exists key_box_number text;

-- The two private rooms at Thungsao, matching the labels on the boxes.
update public.rooms set key_box_number = '111'
  where room_number ilike 'Double Room%' and key_box_number is null;
update public.rooms set key_box_number = '112'
  where room_number ilike 'Family Room%' and key_box_number is null;
