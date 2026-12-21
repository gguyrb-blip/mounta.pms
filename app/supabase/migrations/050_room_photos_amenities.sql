-- 050 — Room photos + amenities, shown on sannstay.com/book (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Guests booking a dorm bed or a private room could only read the name, the bed
-- line and a description — no picture of the room and no list of what's in it.
-- Staff can now attach both from Admin → Rooms, and the booking engine renders
-- whatever is stored, so adding a photo never needs a code change.
--
--   photos     ordered list of public storage paths, first one is the cover
--   amenities  list of keys from lib/room-amenities.ts (aircon, wifi, …)
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS photos    jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS amenities jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Room photos are shown to the public, unlike passports/receipts which stay
-- private, so this bucket is readable by anyone with the URL. Uploads and
-- deletes still go through the admin API using the service role.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'room-photos', 'room-photos', true, 10485760,
  ARRAY['image/jpeg','image/png','image/webp','image/heic']
)
ON CONFLICT (id) DO UPDATE
  SET public = true,
      file_size_limit = 10485760,
      allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/heic'];

-- Anonymous read for that bucket only.
DROP POLICY IF EXISTS "room photos are publicly readable" ON storage.objects;
CREATE POLICY "room photos are publicly readable"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'room-photos');
