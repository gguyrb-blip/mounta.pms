-- 071 · Checking a guest out stops undoing the cleaning, and stops dirtying
--        nine beds that nobody slept in.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice.
--
-- WHAT WENT WRONG. On 23 Sept the housekeeper marked beds 103, 107, 109 and
-- rooms 111, 112 clean at 13:55. At 15:05–15:08 the desk worked through the
-- check-outs, and every one of those units went back to Vacant Dirty. The
-- cleaning was real and recorded; the board simply threw it away.
--
-- Two separate faults in trg_booking_checkout_dirty:
--
--   1. It marks NEW.room_id. A dorm booking carries BOTH a room_id (the
--      dormitory) and a bed_id (the bunk), so one guest leaving bed 103 marked
--      the whole ten-bed dormitory dirty — and left bed 103 itself untouched.
--
--   2. It marks dirty unconditionally. The desk presses "check out" when it
--      gets to the paperwork, which at Thungsao is hours after the guest left
--      and after housekeeping has already been through the room. A button
--      press is administrative catch-up; it is not evidence that a cleaned
--      room got dirty again.
--
-- The rule now: mark the unit that was actually slept in, and leave it alone
-- if somebody already cleaned it today. A stay that both starts and ends on
-- one day would be missed by that — the morning's cleaning would cover the
-- evening's departure — but a same-day stay is not a thing that happens here,
-- and the housekeeper's own list still shows the unit either way.

-- ── 1. The log can name a bed ──────────────────────────────────────────
-- It has only ever had room_id, so a bed was recorded by writing "เตียง 105"
-- into the notes. That is unreadable to a query and to this trigger.
alter table public.room_cleaning_log
  add column if not exists bed_id uuid references public.beds(id) on delete set null;

create index if not exists idx_clean_log_bed on public.room_cleaning_log(bed_id);

comment on column public.room_cleaning_log.bed_id is
  'The bunk this row is about, when it is about one. NULL means the whole room.';

-- Backfill from the notes those rows were written with, so the history that
-- exists keeps meaning what it meant.
update public.room_cleaning_log l
   set bed_id = b.id
  from public.beds b
 where l.bed_id is null
   and l.notes like 'เตียง %'
   and b.room_id = l.room_id
   and split_part(l.notes, ' ', 2) = b.bed_code;   -- 'เตียง 105 · …' → '105'

-- ── 2. The trigger ─────────────────────────────────────────────────────
create or replace function mark_room_dirty_on_checkout()
returns trigger as $$
declare
  v_cleaned_today boolean;
begin
  if new.status <> 'checked_out'
     or old.status is not distinct from 'checked_out' then
    return new;
  end if;

  if new.bed_id is not null then
    -- A bunk. Nine other people's beds are none of this booking's business.
    select exists (
      select 1 from public.room_cleaning_log
       where bed_id = new.bed_id
         and to_status = 'clean'
         and created_at >= (date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')
    ) into v_cleaned_today;

    if not v_cleaned_today then
      update public.beds
         set clean_status = 'dirty', clean_updated_at = now()
       where id = new.bed_id;

      -- room_id is NOT NULL on this table, and a booking is not guaranteed to
      -- carry one alongside its bed. Falling back to the bed's own room keeps
      -- a failed insert from raising inside the trigger and blocking the
      -- check-out that fired it.
      insert into public.room_cleaning_log (room_id, bed_id, property_id, from_status, to_status, notes)
      values (coalesce(new.room_id, (select room_id from public.beds where id = new.bed_id)),
              new.bed_id, new.property_id, 'clean', 'dirty',
              'Auto-marked dirty after check-out · ' || coalesce(new.booking_ref, new.id::text));
    end if;

  elsif new.room_id is not null then
    select exists (
      select 1 from public.room_cleaning_log
       where room_id = new.room_id
         and bed_id is null
         and to_status = 'clean'
         and created_at >= (date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')
    ) into v_cleaned_today;

    if not v_cleaned_today then
      update public.rooms
         set clean_status = 'dirty', clean_updated_at = now()
       where id = new.room_id;

      insert into public.room_cleaning_log (room_id, property_id, from_status, to_status, notes)
      values (new.room_id, new.property_id, 'clean', 'dirty',
              'Auto-marked dirty after check-out · ' || coalesce(new.booking_ref, new.id::text));
    end if;
  end if;

  return new;
end;
$$ language plpgsql set search_path = public;

drop trigger if exists trg_booking_checkout_dirty on public.bookings;
create trigger trg_booking_checkout_dirty
  after update on public.bookings
  for each row
  execute function mark_room_dirty_on_checkout();
