-- SANN Hostel OS — Initial Schema
-- Run this in: Supabase Dashboard → SQL Editor

-- Properties
CREATE TABLE IF NOT EXISTS properties (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  slug        TEXT UNIQUE NOT NULL,
  address     TEXT,
  phone       TEXT,
  wifi_name   TEXT DEFAULT 'sann_guest',
  active      BOOLEAN DEFAULT true,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Enums (safe create)
DO $$ BEGIN CREATE TYPE room_type AS ENUM ('mixed_dorm','female_dorm','private_twin','private_queen'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE bed_position AS ENUM ('upper','lower','single'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE bed_status AS ENUM ('available','occupied','maintenance'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE booking_source AS ENUM ('direct','airbnb','booking_com','agoda','line_oa','walk_in'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE booking_status AS ENUM ('confirmed','checked_in','checked_out','cancelled','no_show'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE payment_status AS ENUM ('pending','paid','partial','refunded'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE locker_status AS ENUM ('available','assigned','maintenance'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE payment_method AS ENUM ('promptpay','card','cash','ota_prepaid'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Rooms
CREATE TABLE IF NOT EXISTS rooms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id     UUID REFERENCES properties(id) ON DELETE CASCADE,
  room_number     TEXT NOT NULL,
  floor           INT NOT NULL,
  type            room_type NOT NULL,
  capacity        INT NOT NULL DEFAULT 4,
  price_per_night NUMERIC(10,2) NOT NULL,
  active          BOOLEAN DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(property_id, room_number)
);

-- Beds
CREATE TABLE IF NOT EXISTS beds (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  bed_code   TEXT NOT NULL,
  position   bed_position NOT NULL DEFAULT 'lower',
  status     bed_status   NOT NULL DEFAULT 'available',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(room_id, bed_code)
);

-- Guests
CREATE TABLE IF NOT EXISTS guests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       TEXT NOT NULL,
  nationality     TEXT,
  date_of_birth   DATE,
  passport_number TEXT,
  phone           TEXT,
  email           TEXT,
  tm30_consent    BOOLEAN DEFAULT false,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_guests_phone ON guests(phone);

-- Bookings
CREATE TABLE IF NOT EXISTS bookings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref           TEXT UNIQUE NOT NULL,
  property_id           UUID REFERENCES properties(id),
  guest_id              UUID REFERENCES guests(id),
  room_id               UUID REFERENCES rooms(id),
  bed_id                UUID REFERENCES beds(id),
  check_in_date         DATE NOT NULL,
  check_out_date        DATE NOT NULL,
  nights                INT,
  room_type             room_type,
  total_amount          NUMERIC(10,2) NOT NULL DEFAULT 0,
  paid_amount           NUMERIC(10,2) NOT NULL DEFAULT 0,
  payment_status        payment_status  NOT NULL DEFAULT 'pending',
  booking_source        booking_source  NOT NULL DEFAULT 'direct',
  status                booking_status  NOT NULL DEFAULT 'confirmed',
  digital_signature     TEXT,
  rules_accepted_at     TIMESTAMPTZ,
  actual_check_in_at    TIMESTAMPTZ,
  actual_check_out_at   TIMESTAMPTZ,
  notes                 TEXT,
  created_at            TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bookings_ref      ON bookings(booking_ref);
CREATE INDEX IF NOT EXISTS idx_bookings_checkin  ON bookings(check_in_date);
CREATE INDEX IF NOT EXISTS idx_bookings_status   ON bookings(status);

-- Lockers
CREATE TABLE IF NOT EXISTS lockers (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id      UUID REFERENCES properties(id),
  locker_number    TEXT NOT NULL,
  floor            INT,
  location         TEXT,
  current_code     TEXT,
  code_valid_until TIMESTAMPTZ,
  status           locker_status NOT NULL DEFAULT 'available',
  booking_id       UUID REFERENCES bookings(id),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(property_id, locker_number)
);
CREATE INDEX IF NOT EXISTS idx_lockers_status ON lockers(status);

-- Payments
CREATE TABLE IF NOT EXISTS payments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  UUID REFERENCES bookings(id) ON DELETE CASCADE,
  amount      NUMERIC(10,2) NOT NULL,
  method      payment_method NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',
  reference   TEXT,
  notes       TEXT,
  paid_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ─── Seed: SANN Thungsao Hostel ───────────────────────────────────────
INSERT INTO properties (name, slug, address, phone, wifi_name) VALUES
  ('SANN Thungsao Hostel','thungsao','Hat Yai, Songkhla 90110','+66 02 555 0142','sann_guest')
ON CONFLICT (slug) DO NOTHING;

-- Seed rooms (3 floors, 4 rooms)
WITH prop AS (SELECT id FROM properties WHERE slug='thungsao' LIMIT 1)
INSERT INTO rooms (property_id, room_number, floor, type, capacity, price_per_night)
SELECT prop.id, r.room_number, r.floor, r.type::room_type, r.capacity, r.price
FROM prop, (VALUES
  ('201', 2, 'mixed_dorm',    6,  490),
  ('202', 2, 'mixed_dorm',    6,  490),
  ('203', 2, 'female_dorm',   4,  540),
  ('204', 2, 'mixed_dorm',    6,  490),
  ('301', 3, 'mixed_dorm',    6,  490),
  ('302', 3, 'female_dorm',   4,  540),
  ('303', 3, 'private_twin',  2, 1090),
  ('304', 3, 'private_queen', 1, 1390)
) AS r(room_number, floor, type, capacity, price)
ON CONFLICT (property_id, room_number) DO NOTHING;

-- Seed beds for room 204 (mixed dorm, 6 beds A–F)
WITH rm AS (SELECT id FROM rooms WHERE room_number='204' LIMIT 1)
INSERT INTO beds (room_id, bed_code, position)
SELECT rm.id, b.code, b.pos::bed_position
FROM rm, (VALUES
  ('A','lower'),('B','upper'),('C','lower'),
  ('D','upper'),('E','lower'),('F','upper')
) AS b(code, pos)
ON CONFLICT (room_id, bed_code) DO NOTHING;

-- Seed lockers (14 on floor 4)
WITH prop AS (SELECT id FROM properties WHERE slug='thungsao' LIMIT 1)
INSERT INTO lockers (property_id, locker_number, floor, location)
SELECT prop.id, n::TEXT, 4, 'Hallway · next to lift'
FROM prop, generate_series(1,14) AS n
ON CONFLICT (property_id, locker_number) DO NOTHING;

-- Sample booking for testing
WITH prop AS (SELECT id FROM properties WHERE slug='thungsao'),
     rm   AS (SELECT id FROM rooms WHERE room_number='204'),
     bed  AS (SELECT id FROM beds WHERE bed_code='B' LIMIT 1),
     g    AS (
       INSERT INTO guests (full_name, nationality, phone, email, tm30_consent)
       VALUES ('Mira K. Tanaka','Japan','+81 90 1234 5678','mira.tanaka@example.com', true)
       ON CONFLICT DO NOTHING
       RETURNING id
     )
INSERT INTO bookings (
  booking_ref, property_id, guest_id, room_id, bed_id,
  check_in_date, check_out_date, nights, room_type,
  total_amount, paid_amount, payment_status, booking_source, status
)
SELECT
  'BK-2026-04812', prop.id, g.id, rm.id, bed.id,
  CURRENT_DATE, CURRENT_DATE + 3, 3, 'mixed_dorm',
  1610, 1610, 'paid', 'booking_com', 'confirmed'
FROM prop, rm, bed, g
ON CONFLICT (booking_ref) DO NOTHING;
