-- 060 — Which emails actually reached the guest, per booking.
--
-- Staff had no way to answer "did they get the confirmation?" except to ask the
-- guest. Worse, a send that never left the building — no RESEND_API_KEY, a
-- rejected address — looked exactly like a successful one from the admin side,
-- because nothing was written down either way.
--
-- So every attempt is recorded, including the failures: a row saying "failed"
-- is the useful one, and its absence is what proves nothing was sent.
CREATE TABLE IF NOT EXISTS public.booking_emails (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  -- booking_confirmed · checkin_complete · booking_cancelled
  kind       TEXT NOT NULL,
  to_email   TEXT,
  -- sent · failed · skipped (email not configured)
  status     TEXT NOT NULL,
  error      TEXT,
  -- Staff email when a person pressed the button; null when the system sent it.
  sent_by    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_emails_booking
  ON public.booking_emails(booking_id, created_at DESC);

ALTER TABLE public.booking_emails ENABLE ROW LEVEL SECURITY;
