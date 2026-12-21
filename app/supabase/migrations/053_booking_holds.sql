-- 053 — Unpaid bookings are holds, not reservations (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- A guest who picked a room at /stay and then walked away from the payment page
-- still landed in Admin as a confirmed reservation. The row has to exist while
-- they pay — otherwise two guests can buy the last bed at once — but it is a
-- HOLD, not a booking, until the money arrives.
--
--   status = 'pending'   → holds the unit, hidden from the confirmed list
--   hold_expires_at      → when an abandoned hold releases itself
--
-- Payment flips it to 'confirmed'. Nothing else treats 'pending' as a sale:
-- reports, stats and revenue all list the statuses they count explicitly.

alter type booking_status add value if not exists 'pending';

alter table public.bookings
  add column if not exists hold_expires_at timestamptz;

-- The sweep looks for expired holds and nothing else.
create index if not exists idx_bookings_hold_expiry
  on public.bookings(hold_expires_at)
  where hold_expires_at is not null;
