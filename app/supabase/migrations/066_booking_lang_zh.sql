-- 066 — Chinese as a third guest language (2026-09)
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- bookings.lang records the language the guest chose at check-in, so the
-- confirmation email and the door-code email arrive in the language they were
-- reading a minute earlier. Migration 054 constrained it to ('th','en').
--
-- Chinese guests now check in at Thungsao in numbers, and a CHECK that does not
-- know about them fails the write rather than the translation: the guest would
-- finish check-in and get an error on the last step, having done everything
-- right. So the constraint is widened before the language is offered.

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_lang_check;

ALTER TABLE bookings
  ADD CONSTRAINT bookings_lang_check
  CHECK (lang IS NULL OR lang IN ('th', 'en', 'zh'));

-- Proof, one row.
SELECT
  (SELECT count(*) FROM pg_constraint
    WHERE conname = 'bookings_lang_check')                       AS constraint_present,
  (SELECT count(*) FROM bookings WHERE lang = 'th')              AS th_now,
  (SELECT count(*) FROM bookings WHERE lang = 'en')              AS en_now,
  (SELECT count(*) FROM bookings WHERE lang = 'zh')              AS zh_now;
