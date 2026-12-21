-- 047 — Per-ROOM-TYPE calendar sync (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Until now every OTA calendar was attached to the PROPERTY
-- (properties.booking_com_ical_url …) and a Booking.com block closed the whole
-- property for that night. That is right for Hatyai — the whole house is one
-- unit — but wrong for Thungsao, where Booking.com lists three separate room
-- types ("10-Bed Male Dormitory Room", "Family Room with Private Bathroom",
-- "Double Room with Private Bathroom") and hands out ONE calendar connection
-- per room type. A dorm selling out must not close the Family Room.
--
-- room_ical_feeds moves the connection down to the room: one row per
-- (room, OTA). The property-level columns keep working untouched, so Hatyai
-- needs no change.
create table if not exists public.room_ical_feeds (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms(id) on delete cascade,
  source       text not null check (source in ('booking_com','airbnb','agoda','trip_com')),
  url          text not null,
  last_sync_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (room_id, source)
);

create index if not exists idx_room_ical_feeds_room on public.room_ical_feeds(room_id);

-- Server-side only (service_role); block anon.
alter table public.room_ical_feeds enable row level security;

-- Which system closed a unit — mirrors daily_rates.closed_source. NULL = a
-- human closed it from the Timeline, and the importer must never reopen it.
alter table public.unit_closures add column if not exists source text;

create index if not exists idx_unit_closures_source on public.unit_closures(source);
