-- ร.ร.4 / ร.ร.3 details the Hotel Act register asks for and the check-in form
-- did not collect: the lead guest's address and occupation, and where the
-- party came from and goes next. Kept on the booking — one answer per stay —
-- and asked once, on the lead guest's page of the online check-in form.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS guest_address    text,
  ADD COLUMN IF NOT EXISTS guest_occupation text,
  ADD COLUMN IF NOT EXISTS arriving_from    text,
  ADD COLUMN IF NOT EXISTS going_to         text;

ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_rr4_len_chk CHECK (
    coalesce(length(guest_address), 0)    <= 300 AND
    coalesce(length(guest_occupation), 0) <= 100 AND
    coalesce(length(arriving_from), 0)    <= 120 AND
    coalesce(length(going_to), 0)         <= 120
  );
