-- 064 — Open-dated bookings (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- ⚠️ RUN THIS FILE IN TWO PASSES. Highlight STEP 1, run it, then highlight
--    STEP 2 and run that. Running the whole file at once fails.
--
--    The SQL editor sends everything as one transaction, and a new enum value
--    is not usable — nor reliably durable — until the transaction that added it
--    has committed. Attempting both at once left the type unchanged and the
--    application reporting `invalid input value for enum booking_status`.
--
-- WHY THE STATUS EXISTS
--
-- A guest pays now and names the dates later. That is a real sale — the money
-- is in the account — but it is not yet a night: no bed is held, no room is
-- occupied, and no revenue is earned until the stay actually happens.
--
-- Every existing status lies about it. `confirmed` holds a bed on dates nobody
-- has agreed to. `pending` means an abandoned payment hold, and mixing the two
-- makes it impossible to tell a paid voucher from someone who walked away from
-- the checkout page.
--
-- check_in_date and check_out_date stay NOT NULL, because the whole system is
-- built on them — the calendar, the board, the rate grid, ADR. An open-dated
-- booking carries a placeholder that means nothing until the guest calls back,
-- which is exactly why it must not reserve anything.


-- ════════════════════════════════════════════════════════════════════
-- STEP 1 — run this line ON ITS OWN, first.
-- ════════════════════════════════════════════════════════════════════

alter type booking_status add value if not exists 'open_date';


-- ════════════════════════════════════════════════════════════════════
-- STEP 2 — then highlight everything below and run it.
-- ════════════════════════════════════════════════════════════════════

-- The unit is NOT held.
--
-- Same rule as cancelled and no_show: a booking that is not going to occupy
-- this bed on these dates must not stop anyone else from booking it. Without
-- this the placeholder dates would quietly take a bed out of sale.
--
-- Compared as TEXT so this step does not depend on the enum value being
-- visible to the planner yet; the behaviour is identical either way.
create or replace function check_no_double_book()
returns trigger as $$
declare
  unit_key uuid;
  clash    text;
begin
  unit_key := coalesce(new.bed_id, new.room_id);

  if new.status::text in ('cancelled', 'no_show', 'open_date') or unit_key is null then
    return new;
  end if;

  select b.booking_ref into clash
    from public.bookings b
   where coalesce(b.bed_id, b.room_id) = unit_key
     and b.id <> new.id
     and b.status::text not in ('cancelled', 'no_show', 'open_date')
     and b.check_in_date < new.check_out_date
     and b.check_out_date > new.check_in_date
   limit 1;

  if clash is not null then
    raise exception 'DOUBLE_BOOK: unit already booked for these dates (clash: %)', clash;
  end if;

  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_no_double_book on public.bookings;
create trigger trg_no_double_book
  before insert or update of check_in_date, check_out_date, room_id, bed_id, status
  on public.bookings
  for each row
  execute function check_no_double_book();

-- Proof: one row, scalar subqueries only, nothing that can fail after the work.
select
  (select count(*) from pg_enum e
     join pg_type t on t.oid = e.enumtypid
    where t.typname = 'booking_status' and e.enumlabel = 'open_date')   as step1_open_date_added,
  (select count(*) from pg_trigger where tgname = 'trg_no_double_book') as step2_trigger,
  (select count(*) from public.bookings where status::text = 'open_date') as open_dated_now;
