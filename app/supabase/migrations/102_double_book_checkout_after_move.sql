-- 102 — Checking out a guest who changed beds part-way
--
-- SANN00937 checked in on 20 Nov in bed 106 and moved to bed 109 on the 22nd
-- (099 lets a checked-in guest move from tonight). On 26 Nov, checking it out
-- was refused: "DOUBLE_BOOK … (clash: SANN00930)". A checked-out row was
-- compared over its WHOLE stay again, 20–25 Nov in bed 109, and SANN00930 had
-- slept in 109 on the 21st, before the move.
--
-- A checked_out stay is now treated like a checked_in one: only tonight
-- onwards can clash. A stay that is over (its check-out day has passed) can
-- clash with nothing, so marking it checked out after the fact always works.
-- Everything else is as in 099.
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

  -- In the house, or already gone: only tonight onwards can still clash. The
  -- nights already slept are history — including the history of a guest who
  -- moved beds part-way, whose past nights sat in another unit (102).
  if new.status in ('checked_in', 'checked_out') and today > new_start then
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
