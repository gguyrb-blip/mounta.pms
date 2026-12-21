-- 042 — Per-UNIT open/close (allotment control) (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Lets staff close a specific UNIT for specific dates from the hostel Timeline —
-- a single dorm bed (unit_id = beds.id) OR a private room (unit_id = rooms.id).
-- One row = that unit closed on that night. Independent of property-level
-- daily_rates.closed. unit_id is just the bed/room UUID as text (matches the
-- Timeline lane key), so no polymorphic FK is needed.
create table if not exists public.unit_closures (
  id         uuid primary key default gen_random_uuid(),
  unit_id    text not null,   -- beds.id (dorm bed) or rooms.id (private room)
  date       date not null,
  created_at timestamptz not null default now(),
  unique (unit_id, date)
);

create index if not exists idx_unit_closures on public.unit_closures(unit_id, date);

-- Server-side only (service_role); block anon.
alter table public.unit_closures enable row level security;
