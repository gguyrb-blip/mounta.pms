-- 054 — Remember which language the guest booked in (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Guest emails are sent long after the guest has closed the page — the booking
-- confirmation goes out when the payment webhook lands, the check-in email when
-- the codes are issued. Neither knows what language the guest was reading
-- unless the booking remembers it.

alter table public.bookings
  add column if not exists lang text check (lang in ('th', 'en'));
