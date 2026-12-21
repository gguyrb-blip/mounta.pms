-- 063 — Out of Order vs Out of Service (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Housekeeping has always had two different ways for a room to be unsellable,
-- and the schema only had one word for both:
--
--   OOO  Out of Order    a real fault — burst pipe, dead air-con. Cannot be
--                        sold, and must come OUT of the occupancy denominator:
--                        counting a broken room as "unsold" makes the hotel
--                        look like it failed to sell something it never had.
--   OOS  Out of Service  minor — a dead bulb, a deep clean. Still counted as
--                        sellable stock, because it can go back within the hour.
--
-- 'maintenance' collapsed the two, so a bulb waiting to be changed dragged the
-- occupancy percentage down exactly as hard as a flooded room. Splitting them
-- is the whole point of having both codes.
--
-- 'maintenance' stays legal so that nothing already written breaks; existing
-- rows move to out_of_order, which is what they were being treated as.

-- ─── rooms ───────────────────────────────────────────────────────────
alter table public.rooms drop constraint if exists rooms_clean_status_check;
alter table public.rooms
  add constraint rooms_clean_status_check
  check (clean_status in ('clean','dirty','cleaning','inspection',
                          'out_of_order','out_of_service','maintenance'));

update public.rooms set clean_status = 'out_of_order' where clean_status = 'maintenance';

-- ─── beds (added by 058, same vocabulary) ────────────────────────────
alter table public.beds drop constraint if exists beds_clean_status_check;
alter table public.beds
  add constraint beds_clean_status_check
  check (clean_status in ('clean','dirty','cleaning','inspection',
                          'out_of_order','out_of_service','maintenance'));

update public.beds set clean_status = 'out_of_order' where clean_status = 'maintenance';

-- ─── A bed must go dirty at check-out, same as a room ────────────────
--
-- 013 marks the ROOM dirty when a booking is checked out, which is right for
-- Hatyai's whole house and does nothing at all for Thungsao: a dorm is sold
-- per bed, so the bed carries the status (058) — and nothing was setting it.
--
-- The bed therefore stayed 'clean' after the guest walked out, and the board
-- would have shown Vacant Ready on an unmade bed: the front desk could sell
-- 109 to a new guest while the last one's sheets were still on it. This is the
-- exact failure the VD code exists to prevent, so the flag has to be set by the
-- database rather than by whoever remembers.
create or replace function mark_bed_dirty_on_checkout()
returns trigger as $$
begin
  if new.status = 'checked_out'
     and old.status is distinct from 'checked_out'
     and new.bed_id is not null then
    -- Never overrides a bed that is out of order or out of service: that is a
    -- decision about the bed itself, not about the guest who just left.
    update public.beds
       set clean_status = 'dirty', clean_updated_at = now()
     where id = new.bed_id
       and clean_status not in ('out_of_order', 'out_of_service', 'maintenance');
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_booking_checkout_bed_dirty on public.bookings;
create trigger trg_booking_checkout_bed_dirty
  after update on public.bookings
  for each row
  execute function mark_bed_dirty_on_checkout();

-- ─── Proof, so the SQL Editor shows something worth reading ──────────
--
-- The editor runs the whole script as one transaction and prints only the LAST
-- statement's result. That makes the final query dangerous: if IT fails, every
-- ALTER above it rolls back, and the run looks like it merely printed an error.
-- The first version of this file ended in a three-way UNION across text, name
-- and "char" columns; it did exactly that, and 063 appeared to have been run
-- while the constraints were untouched.
--
-- So the proof is now one row of scalar subqueries — no UNION, no type
-- resolution, nothing that can fail after the work is done.
select
  (select pg_get_constraintdef(oid) from pg_constraint
    where conname = 'rooms_clean_status_check')                     as rooms_constraint,
  (select pg_get_constraintdef(oid) from pg_constraint
    where conname = 'beds_clean_status_check')                      as beds_constraint,
  (select count(*) from pg_trigger
    where tgname = 'trg_booking_checkout_bed_dirty')                as bed_dirty_trigger,
  (select count(*) from public.beds  where clean_status = 'maintenance')
  + (select count(*) from public.rooms where clean_status = 'maintenance')
                                                                    as legacy_rows_left;
