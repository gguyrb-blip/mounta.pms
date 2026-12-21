-- 043 — Per-unit per-date price override (yield / period rates) (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Lets staff set a different nightly price for a specific unit on specific dates
-- (peak periods, holidays, yield management). One row = that room's price on that
-- night. For the dorm this is the PER-BED price (all beds share the room price).
-- When no row exists for a night, the base rooms.price_per_night applies.
create table if not exists public.unit_rates (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.rooms(id) on delete cascade,
  date       date not null,
  price      numeric not null,
  created_at timestamptz not null default now(),
  unique (room_id, date)
);

create index if not exists idx_unit_rates on public.unit_rates(room_id, date);

alter table public.unit_rates enable row level security;
