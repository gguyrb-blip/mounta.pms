-- 099 — A guest already in the house can be moved from tonight
--
-- SANN00937 (checked in 20 Nov, bed 106) asked on 22 Nov to move to bed 109.
-- The double-booking guard compared the WHOLE stay, and 109 had another guest
-- on the night of the 21st, so the move was refused — although 109 was free
-- from that night on. For a checked_in booking the guard now looks only at the
-- nights from today (Bangkok) onwards; the nights already slept are history.
-- Everything else is as in 097 (early departures free their unit).
-- Idempotent: safe to run twice.

CREATE OR REPLACE FUNCTION public.check_no_double_book()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
declare
  unit_key text := coalesce(new.bed_id::text, new.room_id::text);
  new_start date := new.check_in_date;
  new_end date := new.check_out_date;
  today date := (now() at time zone 'Asia/Bangkok')::date;
  clash_ref text;
begin
  if new.status in ('cancelled', 'no_show') or unit_key is null then
    return new;
  end if;

  -- In the house: only tonight onwards can still clash.
  if new.status = 'checked_in' and today > new_start then
    new_start := today;
  end if;

  -- The row being written may itself be an early departure (097).
  if new.status = 'checked_out' and new.actual_check_out_at is not null
     and (new.actual_check_out_at at time zone 'Asia/Bangkok')::date < new.check_out_date then
    new_end := greatest((new.actual_check_out_at at time zone 'Asia/Bangkok')::date, new.check_in_date);
  end if;

  if new_start >= new_end then
    return new;
  end if;

  select b.booking_ref into clash_ref
  from public.bookings b
  where b.id <> new.id
    and b.status not in ('cancelled', 'no_show')
    and coalesce(b.bed_id::text, b.room_id::text) = unit_key
    and b.check_in_date < new_end
    and (case
           when b.status = 'checked_out' and b.actual_check_out_at is not null
                and (b.actual_check_out_at at time zone 'Asia/Bangkok')::date < b.check_out_date
           then greatest((b.actual_check_out_at at time zone 'Asia/Bangkok')::date, b.check_in_date)
           else b.check_out_date
         end) > new_start
  limit 1;

  if clash_ref is not null then
    raise exception 'DOUBLE_BOOK: unit already booked for these dates (clash: %)', clash_ref;
  end if;

  return new;
end;
$fn$;

DROP TRIGGER IF EXISTS trg_no_double_book ON public.bookings;
CREATE TRIGGER trg_no_double_book
  BEFORE INSERT OR UPDATE OF check_in_date, check_out_date, room_id, bed_id, status
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.check_no_double_book();

-- Proof: what bed 109 holds from tonight on (expect no row that is not
-- cancelled/no_show and runs past today, other than any booking made since).
SELECT b.booking_ref, b.status, b.check_in_date, b.check_out_date
FROM public.bookings b JOIN public.beds bd ON bd.id = b.bed_id
WHERE bd.bed_code = '109' AND b.check_out_date > (now() at time zone 'Asia/Bangkok')::date
  AND b.status NOT IN ('cancelled', 'no_show');
