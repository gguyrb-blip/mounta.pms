-- 041 — Prevent double-booking the same unit (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- A DB safety net behind the app-level availability guards: two concurrent
-- bookings that both pass the check-then-insert race can't both land. Uses a
-- BEFORE trigger (not an EXCLUDE constraint) so EXISTING overlaps are left alone
-- — only NEW/updated rows are validated.
--
-- Unit key = the specific bed (dorm) or the room (private). Overlap =
-- new.check_in < existing.check_out AND new.check_out > existing.check_in.
-- Cancelled bookings never block.

create or replace function public.check_no_double_book()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  unit_key text := coalesce(new.bed_id::text, new.room_id::text);
  clash_ref text;
begin
  if new.status = 'cancelled' or unit_key is null then
    return new;
  end if;

  select b.booking_ref into clash_ref
  from public.bookings b
  where b.id <> new.id
    and b.status <> 'cancelled'
    and coalesce(b.bed_id::text, b.room_id::text) = unit_key
    and b.check_in_date < new.check_out_date
    and b.check_out_date > new.check_in_date
  limit 1;

  if clash_ref is not null then
    raise exception 'DOUBLE_BOOK: unit already booked for these dates (clash: %)', clash_ref;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_no_double_book on public.bookings;
create trigger trg_no_double_book
  before insert or update of check_in_date, check_out_date, room_id, bed_id, status
  on public.bookings
  for each row execute function public.check_no_double_book();
