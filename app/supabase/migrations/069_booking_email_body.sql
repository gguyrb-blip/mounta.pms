-- 069 — Keep the body of every guest email, not just the fact of it (2026-09)
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- booking_emails already records that a confirmation went out, to which
-- address, and whether the provider took it. What it could never answer is the
-- question staff actually get asked: "what did the guest receive?" A guest who
-- says the door code never arrived, or arrived wrong, leaves the desk with a
-- row that says 'sent' and nothing to check it against.
--
-- So the rendered HTML is kept with the row. Every guest email leaves through
-- sendEmail(), which now hands the body back for the log to store, so no send
-- site has to remember to do it.
--
-- Nullable, and the 92 rows already here stay NULL: the bodies they described
-- were never captured and inventing them by re-rendering today's data would be
-- worse than an honest gap — a re-render shows the booking as it is NOW, which
-- is exactly the thing in dispute when somebody asks what was sent.
--
-- Size: a guest email is 6–12 KB of HTML, most of it the inline font CSS. At
-- roughly a hundred sends a month that is about 1 MB a year, which is cheaper
-- than one guest photo.

ALTER TABLE booking_emails
  ADD COLUMN IF NOT EXISTS html    TEXT,
  ADD COLUMN IF NOT EXISTS subject TEXT;

COMMENT ON COLUMN booking_emails.html IS
  'The rendered body the guest was sent. NULL for rows written before 069.';
COMMENT ON COLUMN booking_emails.subject IS
  'Subject line as sent. NULL for rows written before 069.';

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'booking_emails' AND column_name = 'html')    AS html_added,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'booking_emails' AND column_name = 'subject') AS subject_added,
  (SELECT count(*) FROM booking_emails)                              AS rows_now,
  (SELECT count(*) FROM booking_emails WHERE html IS NOT NULL)       AS with_body;
