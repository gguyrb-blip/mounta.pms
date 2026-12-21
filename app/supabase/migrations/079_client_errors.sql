-- 079 · Crashes on a guest's phone, kept long enough to be noticed
--
-- /api/client-error already writes a log line and, deduplicated, an email.
-- Neither tells anyone HOW OFTEN it is happening, which is the actual question
-- — the owner's words were "ก่อนหน้านี้ไม่ค่อยเจอ error เลย", and nothing in
-- the system could confirm or deny that. A count needs rows.
--
-- The write path is UNAUTHENTICATED by necessity: it is reached by somebody
-- whose page just died, so there is no session to require. That shapes the
-- table:
--
--   · RLS is on with NO policy at all, so anon and authenticated can neither
--     read nor write it. The API route uses the service-role client, which
--     bypasses RLS — that route is the only way in, and it truncates and caps
--     everything before it gets here.
--   · No guest identifiers. The path arrives already scrubbed of stay-pass
--     tokens (see safePath); a token in this table would be a copy of a
--     guest's door codes sitting in a log.
--
-- `signature` is what the bell groups by — the same break on the same page is
-- one problem however many times it is hit. Stored rather than computed so the
-- grouping cannot drift from what the route deduplicated on.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS client_errors (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref         TEXT NOT NULL,
  signature   TEXT NOT NULL,
  message     TEXT NOT NULL,
  path        TEXT NOT NULL,
  digest      TEXT,
  stack       TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Set when somebody has looked and does not want to be told again. The bell
  -- reads unresolved rows only.
  resolved_at TIMESTAMPTZ
);

COMMENT ON TABLE client_errors IS
  'Unhandled client-side render errors reported by app/global-error.tsx. Written only by /api/client-error via the service role; RLS denies everyone else. Paths are scrubbed of stay-pass tokens before insert.';

ALTER TABLE client_errors ENABLE ROW LEVEL SECURITY;

-- The bell asks "what is unresolved, newest first".
CREATE INDEX IF NOT EXISTS client_errors_open_idx
  ON client_errors (created_at DESC) WHERE resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS client_errors_signature_idx ON client_errors (signature);
