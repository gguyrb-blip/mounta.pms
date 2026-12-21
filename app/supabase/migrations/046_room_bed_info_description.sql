-- 046 — Guest-facing room copy: bed details + description (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- The booking engine used to label units from a hardcoded dictionary in
-- lib/hostel-availability.ts, so renaming a room or adding one meant a code
-- change. These two columns move that copy into the room record itself, edited
-- from Admin → Rooms, and the website renders whatever is stored here.
--
--   bed_info    one line about the sleeping arrangement, e.g.
--               "2 เตียงควีน + เตียง 2 ชั้น 1 หลัง · นอนได้ 6 ท่าน"
--   description short paragraph shown under the room name on /book
--
-- Both are optional — a room with neither falls back to the old
-- "sleeps N · M left" line, so existing rooms keep working untouched.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS bed_info    text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS description text;
