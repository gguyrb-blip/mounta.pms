-- 002 — Admin dashboard, Hatyai property, iCal sync, remote check-in form
-- Run this in: Supabase Dashboard → SQL Editor

-- ─── Extend properties for OTA & iCal sync ────────────────────────────
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS property_type        TEXT    DEFAULT 'hostel',
  ADD COLUMN IF NOT EXISTS description          TEXT,
  ADD COLUMN IF NOT EXISTS airbnb_ical_url      TEXT,
  ADD COLUMN IF NOT EXISTS booking_com_ical_url TEXT,
  ADD COLUMN IF NOT EXISTS agoda_ical_url       TEXT,
  ADD COLUMN IF NOT EXISTS ical_last_sync_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS base_price_per_night NUMERIC(10,2);

-- NOTE: We use property_type='house' to distinguish Hatyai (whole-house rental)
-- from Thungsao (hostel). The room_type enum stays as-is; Hatyai's bookable
-- "WHOLE" room uses private_queen since the differentiation is at property level.

-- ─── Extend bookings for iCal + remote check-in form ──────────────────
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS ical_uid                    TEXT,
  ADD COLUMN IF NOT EXISTS checkin_form_token          TEXT,
  ADD COLUMN IF NOT EXISTS checkin_form_sent_at        TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checkin_form_completed_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS num_guests                  INT DEFAULT 1,
  ADD COLUMN IF NOT EXISTS door_code                   TEXT,
  ADD COLUMN IF NOT EXISTS ota_guest_name              TEXT,
  ADD COLUMN IF NOT EXISTS internal_notes              TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_ical_uid ON bookings(ical_uid) WHERE ical_uid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_form_token ON bookings(checkin_form_token) WHERE checkin_form_token IS NOT NULL;

-- ─── Seed SANN Stay Hatyai (4BR house) ─────────────────────────────────
INSERT INTO properties (name, slug, address, phone, property_type, description, base_price_per_night)
VALUES (
  'SANN Stay Hatyai - 4BR House',
  'hatyai',
  'Hat Yai, Songkhla (4 min to Lee Garden)',
  '+66 02 555 0142',
  'house',
  '4-bedroom house · sleeps up to 8 · 4 min walk to Lee Garden',
  4500
)
ON CONFLICT (slug) DO NOTHING;

-- Update Thungsao with property_type
UPDATE properties
SET property_type = 'hostel', base_price_per_night = 490
WHERE slug = 'thungsao' AND property_type IS NULL;

-- Hatyai is rented as ONE unit (whole house) — single "room" entry
WITH prop AS (SELECT id FROM properties WHERE slug='hatyai' LIMIT 1)
INSERT INTO rooms (property_id, room_number, floor, type, capacity, price_per_night)
SELECT prop.id, 'WHOLE', 1, 'private_queen', 8, 4500
FROM prop
ON CONFLICT (property_id, room_number) DO NOTHING;

-- ─── RLS policies for staff/admin pages ───────────────────────────────
-- (Admin pages use service_role via API routes, so RLS doesn't block them.)
-- Public client (anon) only needs to read rooms/beds for kiosk walk-in flow.

ALTER TABLE rooms      ENABLE ROW LEVEL SECURITY;
ALTER TABLE beds       ENABLE ROW LEVEL SECURITY;
ALTER TABLE properties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rooms_public_read"      ON rooms;
DROP POLICY IF EXISTS "beds_public_read"       ON beds;
DROP POLICY IF EXISTS "properties_public_read" ON properties;

CREATE POLICY "rooms_public_read"      ON rooms      FOR SELECT USING (true);
CREATE POLICY "beds_public_read"       ON beds       FOR SELECT USING (true);
CREATE POLICY "properties_public_read" ON properties FOR SELECT USING (true);
