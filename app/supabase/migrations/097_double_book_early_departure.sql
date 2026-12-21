-- 097 — The double-booking guard lets go of a bed its guest has already left
--
-- A checked-out guest frees their unit from the day they actually left
-- (lib/stay-hold, 21 Nov 2026). The app already said so everywhere, but this
-- trigger — the last word on every insert — still compared booked dates only,
-- so creating the next booking on bed 108 (SANN00948 checked in and out on
-- 21 Nov) was refused with DOUBLE_BOOK.
--
-- Same rule as lib/stay-hold holdEnd(): an existing booking holds its unit up
-- to its check-out date, or — when it is checked_out — up to the Bangkok date
-- of actual_check_out_at if that came sooner (never before its check-in).
-- Nothing else changes: cancelled and no_show still hold nothing.
--
-- Idempotent: safe to run twice.

CREATE OR REPLACE FUNCTION public.check_no_double_book()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
declare
  unit_key text := coalesce(new.bed_id::text, new.room_id::text);
  new_end date := new.check_out_date;
  clash_ref text;
begin
  if new.status in ('cancelled', 'no_show') or unit_key is null then
    return new;
  end if;

  -- The row being written may itself be an early departure.
  if new.status = 'checked_out' and new.actual_check_out_at is not null
     and (new.actual_check_out_at at time zone 'Asia/Bangkok')::date < new.check_out_date then
    new_end := greatest((new.actual_check_out_at at time zone 'Asia/Bangkok')::date, new.check_in_date);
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
         end) > new.check_in_date
  limit 1;

  if clash_ref is not null then
    raise exception 'DOUBLE_BOOK: unit already booked for these dates (clash: %)', clash_ref;
  end if;

  return new;
end;
$fn$;

-- The trigger itself is unchanged (still attached by 062); re-attach in case.
DROP TRIGGER IF EXISTS trg_no_double_book ON public.bookings;
CREATE TRIGGER trg_no_double_book
  BEFORE INSERT OR UPDATE OF check_in_date, check_out_date, room_id, bed_id, status
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.check_no_double_book();

-- ── Proof: bed 108 on the night of 21 Nov 2026 ────────────────────────
-- Expect SANN00948 with holds_until = 2026-11-21 (free that night).
SELECT b.booking_ref, b.status, b.check_in_date, b.check_out_date,
       case when b.status = 'checked_out' and b.actual_check_out_at is not null
                 and (b.actual_check_out_at at time zone 'Asia/Bangkok')::date < b.check_out_date
            then greatest((b.actual_check_out_at at time zone 'Asia/Bangkok')::date, b.check_in_date)
            else b.check_out_date end AS holds_until
FROM public.bookings b JOIN public.beds bd ON bd.id = b.bed_id
WHERE bd.bed_code = '108' AND b.check_in_date <= '2026-11-21' AND b.check_out_date > '2026-11-21'
  AND b.status NOT IN ('cancelled', 'no_show');
