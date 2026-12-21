-- 073 · Check what is actually installed, then make sure it is the right thing.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice. It prints a result at the end — read it.
--
-- WHY THIS EXISTS. After 072 was run, a real check-out was tested against a
-- bed marked out_of_order. The bed was set to 'dirty' anyway, and the log row
-- it wrote carried a bed_id — which only the 071/072 family writes, so the new
-- function was running. But the out-of-order protection that 072 adds was not
-- applied. The behaviour matches 071's function body exactly.
--
-- Somewhere between pasting and running, the CREATE OR REPLACE in 072 did not
-- land. Rather than guess at which part, this file re-applies the function on
-- its own and then SHOWS you what the database ended up with, so the next
-- answer comes from the database rather than from another test.

-- ── The function, once more ────────────────────────────────────────────
drop trigger if exists trg_booking_checkout_bed_dirty on public.bookings;
drop function if exists mark_bed_dirty_on_checkout();

create or replace function mark_room_dirty_on_checkout()
returns trigger as $$
declare
  v_cleaned_today boolean;
  -- A unit taken out of the inventory stays out of it: 'out of order' is a
  -- decision about the bed, and a guest leaving does not overrule it.
  v_held text[] := array['out_of_order', 'out_of_service', 'maintenance'];
begin
  if new.status <> 'checked_out'
     or old.status is not distinct from 'checked_out' then
    return new;
  end if;

  if new.bed_id is not null then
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
         and not (clean_status = any (v_held));

      -- Only log what actually changed: a held bed was not made dirty, and a
      -- row saying it was would be the record lying.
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
         and not (clean_status = any (v_held));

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

-- ── What the database now holds ────────────────────────────────────────
-- The editor prints only the LAST statement, so this is the last statement.
-- All four rows should read OK.
select check_name, result from (
  select 1 as n, 'มีคอลัมน์ bed_id ใน room_cleaning_log' as check_name,
         case when exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'room_cleaning_log'
              and column_name = 'bed_id')
         then 'OK' else 'ยังไม่มี — ต้องรัน 071 ก่อน' end as result
  union all
  select 2, 'trigger ที่ทำงานตอนเช็คเอาต์ (ต้องเหลือตัวเดียว)',
         coalesce((select string_agg(tgname, ', ' order by tgname)
                     from pg_trigger
                    where tgrelid = 'public.bookings'::regclass
                      and not tgisinternal
                      and tgname like '%dirty%'), 'ไม่มีเลย')
  union all
  select 3, 'ฟังก์ชันรู้จักสถานะที่ห้ามเขียนทับ (out_of_order)',
         case when (select prosrc from pg_proc
                     where proname = 'mark_room_dirty_on_checkout'
                     limit 1) like '%v_held%'
         then 'OK' else 'ยังเป็นเวอร์ชันเก่า' end
  union all
  select 4, 'ฟังก์ชันเว้นห้องที่เก็บไปแล้ววันนี้',
         case when (select prosrc from pg_proc
                     where proname = 'mark_room_dirty_on_checkout'
                     limit 1) like '%v_cleaned_today%'
         then 'OK' else 'ยังเป็นเวอร์ชันเก่า' end
) checks order by n;
