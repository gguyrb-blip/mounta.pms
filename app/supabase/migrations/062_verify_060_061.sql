-- 062 — Re-apply 060 + 061, and PROVE it worked (2026-08)
--
-- Both were reported as run, but neither reached the database: booking_emails
-- was still missing and the double-book trigger still let three bookings onto
-- one bed. Most likely an error part-way through a paste that aborted the rest.
--
-- So this file is one paste, safe to run as many times as you like, and it ENDS
-- by printing what it found. If the last two result tables say ok, it worked —
-- no need to trust that it did.

-- ── 060 · the record of every guest email we attempt ──────────────────
CREATE TABLE IF NOT EXISTS public.booking_emails (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  to_email   TEXT,
  status     TEXT NOT NULL,
  error      TEXT,
  sent_by    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_emails_booking
  ON public.booking_emails(booking_id, created_at DESC);

ALTER TABLE public.booking_emails ENABLE ROW LEVEL SECURITY;

-- ── 061 · a no-show holds nothing, and the guard is attached ──────────
CREATE OR REPLACE FUNCTION public.check_no_double_book()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
declare
  unit_key text := coalesce(new.bed_id::text, new.room_id::text);
  clash_ref text;
begin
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
$fn$;

DROP TRIGGER IF EXISTS trg_no_double_book ON public.bookings;
CREATE TRIGGER trg_no_double_book
  BEFORE INSERT OR UPDATE OF check_in_date, check_out_date, room_id, bed_id, status
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.check_no_double_book();

-- The API caches the table list; a new table stays invisible until it reloads.
NOTIFY pgrst, 'reload schema';

-- ── Proof ────────────────────────────────────────────────────────────
SELECT 'booking_emails table' AS check,
       CASE WHEN to_regclass('public.booking_emails') IS NULL
            THEN 'MISSING' ELSE 'ok' END AS result;

SELECT 'double-book trigger' AS check,
       CASE WHEN EXISTS (
         SELECT 1 FROM pg_trigger
         WHERE tgname = 'trg_no_double_book'
           AND tgrelid = 'public.bookings'::regclass
           AND NOT tgisinternal
       ) THEN 'ok' ELSE 'MISSING' END AS result;
