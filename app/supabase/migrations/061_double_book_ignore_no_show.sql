-- 061 — A no-show does not hold a bed, and the guard is actually attached (2026-08)
--
-- Re-runnable. Running it a second time is safe and is the fix if the trigger
-- was missing: 041 defined this guard, but on the live database the TRIGGER was
-- never attached — three confirmed bookings could be inserted onto the same bed
-- for the same night with no complaint. Replacing the function alone would not
-- have helped, because nothing was calling it.
--
-- The double-book trigger blocked on every status except 'cancelled', so a
-- booking marked no_show still reserved its unit at the database level. The
-- admin screens disagree: they treat cancelled and no_show alike, because a
-- guest who never arrived is not sleeping in the bed.
--
-- The result was a bed shown as free that refused to accept a move, with a
-- DOUBLE_BOOK error naming a reservation nobody ever turned up for.
CREATE OR REPLACE FUNCTION public.check_no_double_book()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  unit_key text := coalesce(new.bed_id::text, new.room_id::text);
  clash_ref text;
begin
  -- A booking that is not happening cannot clash with anything.
  if new.status in ('cancelled', 'no_show') or unit_key is null then
    return new;
  end if;

  select b.booking_ref into clash_ref
  from public.bookings b
  where b.id <> new.id
    and b.status not in ('cancelled', 'no_show')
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

-- The guard is worthless unless something calls it. Dropping first makes this
-- safe to run again.
DROP TRIGGER IF EXISTS trg_no_double_book ON public.bookings;
CREATE TRIGGER trg_no_double_book
  BEFORE INSERT OR UPDATE OF check_in_date, check_out_date, room_id, bed_id, status
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.check_no_double_book();
