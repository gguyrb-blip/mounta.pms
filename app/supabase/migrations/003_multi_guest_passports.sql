-- 003 — Multi-guest check-in with passport photos for TM.30
-- Run this in: Supabase Dashboard → SQL Editor

-- ─── booking_guests: one row per guest per booking ────────────────────
CREATE TABLE IF NOT EXISTS booking_guests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  guest_index         INT NOT NULL,                    -- 1, 2, 3, ...
  full_name           TEXT NOT NULL,
  nationality         TEXT,
  date_of_birth       DATE,
  passport_number     TEXT,
  passport_photo_url  TEXT,                            -- Supabase Storage URL
  phone               TEXT,                            -- only filled for primary
  email               TEXT,                            -- only filled for primary
  is_primary          BOOLEAN DEFAULT FALSE,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (booking_id, guest_index)
);

CREATE INDEX IF NOT EXISTS idx_booking_guests_booking ON booking_guests(booking_id);

-- ─── RLS — only service_role writes; check-in form uses anon via API route ──
ALTER TABLE booking_guests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "booking_guests_service_all" ON booking_guests;
CREATE POLICY "booking_guests_service_all" ON booking_guests
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- ─── Storage bucket for passport photos ───────────────────────────────
-- IMPORTANT: Run this section AFTER creating the table.
-- The bucket is PRIVATE — passport photos are PII and should never be public.
-- Access is gated through API routes using service_role.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'passports',
  'passports',
  FALSE,                                              -- private bucket
  10485760,                                           -- 10 MB max per file
  ARRAY['image/jpeg', 'image/png', 'image/heic', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage policies: only service_role can read/write
DROP POLICY IF EXISTS "passport_service_select" ON storage.objects;
DROP POLICY IF EXISTS "passport_service_insert" ON storage.objects;
DROP POLICY IF EXISTS "passport_service_delete" ON storage.objects;

CREATE POLICY "passport_service_select" ON storage.objects
  FOR SELECT USING (bucket_id = 'passports' AND auth.role() = 'service_role');
CREATE POLICY "passport_service_insert" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'passports' AND auth.role() = 'service_role');
CREATE POLICY "passport_service_delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'passports' AND auth.role() = 'service_role');

-- ─── Helper view: count completed photos per booking ──────────────────
-- Used in admin dashboard to flag bookings still missing photos.
CREATE OR REPLACE VIEW booking_passport_status AS
SELECT
  b.id                                                   AS booking_id,
  b.num_guests                                           AS expected_count,
  COALESCE(COUNT(bg.id) FILTER (WHERE bg.passport_photo_url IS NOT NULL), 0) AS uploaded_count,
  CASE
    WHEN b.num_guests IS NULL OR b.num_guests = 0 THEN FALSE
    WHEN COUNT(bg.id) FILTER (WHERE bg.passport_photo_url IS NOT NULL) >= b.num_guests THEN TRUE
    ELSE FALSE
  END                                                    AS all_uploaded
FROM bookings b
LEFT JOIN booking_guests bg ON bg.booking_id = b.id
GROUP BY b.id, b.num_guests;
