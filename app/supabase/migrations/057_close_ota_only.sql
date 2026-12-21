-- 057 — Close a date on the OTAs only (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- daily_rates.closed shuts a date everywhere: it goes out in the iCal feeds the
-- OTAs read AND blocks the direct booking engine. There was no way to say "stop
-- Booking.com / Airbnb / Agoda / Trip.com selling this night, but keep taking
-- direct and walk-in guests" — which is what you want on days nobody is around
-- to key an OTA reservation into the system in time.
--
-- closed_ota does exactly that, and nothing more: it is emitted as a block in
-- the OTA iCal feeds, and is deliberately ignored by the direct booking engine,
-- /stay walk-in, and the agent availability API.
--
-- Independent of `closed`: a date can be closed_ota only, closed to everyone, or
-- both (both = the same as closed).

alter table public.daily_rates
  add column if not exists closed_ota boolean not null default false;

-- Dates already closed to everyone are unaffected — this only adds the new,
-- narrower switch.
create index if not exists idx_daily_rates_closed_ota
  on public.daily_rates(property_id, date) where closed_ota;
