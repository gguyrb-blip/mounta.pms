-- 040 — TTLock passcode tracking (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Store the issued keypad passcode id + lock id per booking so the code can be
-- deleted from the lock automatically when the booking is cancelled (or the code
-- is regenerated). Nullable + additive → safe for existing bookings.
alter table public.bookings
  add column if not exists ttlock_passcode_id bigint,
  add column if not exists ttlock_lock_id     bigint;
