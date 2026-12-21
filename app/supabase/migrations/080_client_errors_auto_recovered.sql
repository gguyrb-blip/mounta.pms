-- 080 · Telling "the guest saw this" apart from "we fixed it before they did"
--
-- A chunk that 404s after a deploy is now reloaded through automatically, so
-- the guest sees a flicker instead of an apology. The report is still sent —
-- deliberately, because losing the count was the only real argument against
-- auto-reloading at all, and sending first keeps it.
--
-- But the two cases must not sit in the bell as one number. Forty crashes
-- nobody experienced is a fact about how often we deploy; forty crashes guests
-- actually stared at is an emergency. Same table, different column, so the bell
-- can say both without the counts contaminating each other.
--
-- Safe to re-run.

ALTER TABLE client_errors
  ADD COLUMN IF NOT EXISTS auto_recovered BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN client_errors.auto_recovered IS
  'true when global-error reloaded the page itself (a stale chunk after a deploy) and the guest never read the error screen.';
