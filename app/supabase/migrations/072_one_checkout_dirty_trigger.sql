-- 072 · The other trigger. 071 was only half the fix.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice. Requires 071.
--
-- 071 taught mark_room_dirty_on_checkout() to mark the bunk rather than the
-- whole dormitory, and to leave alone anything housekeeping had already
-- cleaned that day. Tested against a real check-out afterwards, the bed went
-- dirty anyway — and no log row was written for it.
--
-- Because migration 063 had added a SECOND trigger, trg_booking_checkout_bed_dirty,
-- which does the same job on beds only: unconditionally, and silently. Both
-- fire on the same UPDATE, so 071's careful decision to skip was overwritten
-- microseconds later by a trigger that does not ask.
--
-- 063 was right about the failure it was fixing — a bed left 'clean' after a
-- guest walks out is a bed the desk can sell with the last guest's sheets on
-- it — and right that the database, not whoever remembers, has to set the
-- flag. It just now has somewhere better to live: 071's function already marks
-- beds, already logs it, and already knows when to keep its hands off. So the
-- second trigger goes, and the one that stays inherits 063's other rule, which
-- 071 had lost:
--
--   A bed or room that is out of order, out of service or under maintenance is
--   not made "dirty" by a guest leaving. That is a decision about the unit
--   itself, and a check-out does not get to overrule it.

-- ── 1. One trigger, not two ────────────────────────────────────────────
drop trigger if exists trg_booking_checkout_bed_dirty on public.bookings;
drop function if exists mark_bed_dirty_on_checkout();

-- ── 2. …and it keeps 063's protection ──────────────────────────────────
create or replace function mark_room_dirty_on_checkout()
returns trigger as $$
declare
  v_cleaned_today boolean;
  -- A unit taken out of the inventory stays out of it. Kept as a list so the
  -- room branch and the bed branch cannot drift apart.
  v_held constant text[] := array['out_of_order', 'out_of_service', 'maintenance'];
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
       where id = new.bed_id
         and clean_status <> all (v_held);

      -- Only log what actually changed: a held bed was not made dirty, and a
      -- log row saying it was would be the record lying.
      if found then
        insert into public.room_cleaning_log (room_id, bed_id, property_id, from_status, to_status, notes)
        values (coalesce(new.room_id, (select room_id from public.beds where id = new.bed_id)),
                new.bed_id, new.property_id, 'clean', 'dirty',
                'Auto-marked dirty after check-out · ' || coalesce(new.booking_ref, new.id::text));
      end if;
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
       where id = new.room_id
         and clean_status <> all (v_held);

      if found then
        insert into public.room_cleaning_log (room_id, property_id, from_status, to_status, notes)
        values (new.room_id, new.property_id, 'clean', 'dirty',
                'Auto-marked dirty after check-out · ' || coalesce(new.booking_ref, new.id::text));
      end if;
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
