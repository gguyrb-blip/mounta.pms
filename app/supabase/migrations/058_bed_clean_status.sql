-- 058 — Housekeeping status per BED (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- rooms.clean_status is one flag for a whole room, which is right for a room
-- sold whole and useless for a 10-bed dorm: housekeeping strips bed 105 and
-- leaves the other nine made up, and the room can be "dirty" and "clean" at the
-- same time depending on which bed you mean.
--
-- beds.status already exists but means something else (available / occupied /
-- maintenance — whether the bed can be sold). Cleanliness is a separate axis:
-- an occupied bed can be clean, a free bed can be waiting to be stripped.

alter table public.beds
  add column if not exists clean_status text not null default 'clean',
  add column if not exists clean_updated_at timestamptz;

-- Same vocabulary as rooms.clean_status, so one set of labels serves both.
alter table public.beds
  drop constraint if exists beds_clean_status_check;
alter table public.beds
  add constraint beds_clean_status_check
  check (clean_status in ('clean', 'dirty', 'cleaning', 'inspection', 'maintenance'));

create index if not exists idx_beds_clean_status on public.beds(room_id, clean_status);
