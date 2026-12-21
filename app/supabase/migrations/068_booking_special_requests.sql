-- 068 — Special requests as tags on a booking (2026-09)
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- WHY NOT JUST notes
--
-- `notes` already holds anything unusual about a stay, and it will go on doing
-- that. What a sentence cannot do is be seen at a glance or counted. "ลูกค้าขอ
-- เข้าก่อนบ่ายสาม" written into a paragraph is invisible on the room board at
-- 11am, which is the one moment it changes what housekeeping does.
--
-- Five fixed values, because each one is a different person's job: the check-in
-- and check-out shifts are housekeeping's problem — a room that has to be ready
-- early, or one that comes free early or late — a late arrival is the desk's,
-- and an extra bed is a bed somebody carries upstairs plus linen that has to go
-- to the laundry. A sixth would be a one-line change here.
--
-- TEXT[] rather than a join table: this is a short closed list read on every
-- screen that shows a booking, and a join for five possible values would cost a
-- query everywhere to save nothing. The CHECK is what keeps it a closed list —
-- the API validates too, but the column should not depend on the API being the
-- only way in.

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS special_requests TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_special_requests_check;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_special_requests_check
  CHECK (special_requests <@ ARRAY['early_checkin','late_checkin','late_checkout','early_checkout','extra_bed']::TEXT[]);

-- The room board asks "which of today's arrivals want something", so the index
-- is on the array, not on the booking.
CREATE INDEX IF NOT EXISTS idx_bookings_special_requests
  ON bookings USING GIN (special_requests);

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'bookings' AND column_name = 'special_requests')      AS column_added,
  (SELECT count(*) FROM pg_constraint
    WHERE conname = 'bookings_special_requests_check')                       AS check_present,
  (SELECT count(*) FROM bookings)                                            AS rows_now,
  (SELECT count(*) FROM bookings WHERE array_length(special_requests,1) > 0) AS with_requests;
