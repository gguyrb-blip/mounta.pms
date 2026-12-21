-- 081 — Complimentary stays (2026-10)
-- Run in: Supabase Dashboard → SQL Editor
--
-- A room given away — an influencer barter, a VIP, a goodwill night after a
-- complaint — was keyed as a ฿0 "direct" booking. The room was correctly held
-- and occupancy was right, but the night counted as SOLD, so ADR was divided by
-- a night that earned nothing: Thungsao's November reads ฿607 with those two
-- nights in the denominator and ฿670 without them. It was also invisible as a
-- giveaway — nothing recorded why the room went out, or what it was worth.
--
--   is_complimentary  the night is occupied but not sold (excluded from ADR)
--   comp_reason       why it was given
--   comp_value        what it would have sold for — the real cost of the review
--
-- A comp still counts for occupancy and RevPAR: the room WAS used, and it WAS
-- available. Only ADR's denominator changes.
--
-- A NO-SHOW is the opposite case and is NOT one of these. The rate is
-- non-refundable, so the money was earned and kept — the night sold, the guest
-- simply never came. Admin → Accounting used to drop it from ADR entirely;
-- it now counts for ADR and not for occupancy.

alter table public.bookings
  add column if not exists is_complimentary boolean not null default false;

alter table public.bookings
  add column if not exists comp_reason text
    check (comp_reason is null or comp_reason in
      ('barter', 'vip', 'service_recovery', 'owner', 'staff', 'other'));

alter table public.bookings
  add column if not exists comp_value numeric(10,2);

-- Only the giveaways, which are rare — a partial index stays small.
create index if not exists idx_bookings_complimentary
  on public.bookings(property_id, check_in_date)
  where is_complimentary;

-- SANN00804 — barter review stay, Double Room 16–18 Nov at ฿790/night.
update public.bookings
set is_complimentary = true,
    comp_reason      = 'barter',
    comp_value       = 1580
where booking_ref = 'SANN00804';
