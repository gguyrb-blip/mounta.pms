-- 035 — SANN Thungsao self check-in / walk-in: key-box combos + door-PIN metadata
-- Key boxes are MECHANICAL (system just stores & displays the combo). Box number
-- = unit number: dorm beds 1–10 each have their own box; rooms 11 & 12 too.
--   → dorm bed combos live on beds.key_box_code (box number = beds.bed_code)
--   → private-room combos live on rooms.key_box_code (box number = rooms.room_number)
-- The main-door PIN (per stay, from the lock adapter) reuses bookings.door_code;
-- door_pin_expires_at records when it auto-expires (for display / future cleanup).
-- Run in: Supabase Dashboard → SQL Editor.

ALTER TABLE beds  ADD COLUMN IF NOT EXISTS key_box_code TEXT;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS key_box_code TEXT;

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS door_pin_expires_at TIMESTAMPTZ;

-- Seed placeholder combos so the flow shows something before the owner sets real
-- ones (rotate ~weekly from the admin). Dorm boxes = bed number, rooms 11/12.
UPDATE beds b SET key_box_code = COALESCE(b.key_box_code, lpad(b.bed_code, 4, '0'))
FROM rooms r JOIN properties p ON p.id = r.property_id
WHERE b.room_id = r.id AND p.slug = 'thungsao' AND r.room_number = 'Dorm';

UPDATE rooms r SET key_box_code = COALESCE(r.key_box_code, r.room_number || '00')
FROM properties p
WHERE p.id = r.property_id AND p.slug = 'thungsao' AND r.room_number IN ('11', '12');
