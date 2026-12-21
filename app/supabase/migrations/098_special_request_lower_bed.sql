-- 098 — Special request "Lower Bed" (LBD)
--
-- A dorm guest who must sleep on a lower bunk. One more key in the fixed list
-- of lib/special-requests; the CHECK from 068 is widened to allow it.
-- Idempotent: safe to run twice.

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_special_requests_check;
ALTER TABLE bookings
  ADD CONSTRAINT bookings_special_requests_check
  CHECK (special_requests <@ ARRAY['early_checkin','late_checkin','late_checkout','early_checkout','extra_bed','lower_bed']::TEXT[]);

-- Proof: the constraint now names lower_bed.
SELECT pg_get_constraintdef(oid) AS check_definition
FROM pg_constraint WHERE conname = 'bookings_special_requests_check';
