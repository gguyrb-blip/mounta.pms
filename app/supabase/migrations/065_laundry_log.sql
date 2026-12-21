-- 065 — Laundry dispatch & return log (2026-08)
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- WHAT THIS REPLACES
--
-- A paper book from the laundry: one carbon slip per pickup, ticked by hand,
-- signed at the bottom by whoever handed the bags over and again by whoever
-- counted them back. It works, right up until a slip goes missing or the
-- bundle comes back three pillowcases light and nobody can say what left the
-- building. The counts only mean something as a PAIR — sent, then returned —
-- so both halves live on one row and the shortfall is arithmetic, not memory.
--
-- WHY items IS JSONB
--
-- The list is the laundry's printed form, twenty-four lines that change only
-- when they reprint it. A child table would add a join to every read for a
-- shape that is really one document, and the questions asked of it are about
-- one batch at a time: what went, what came back, what is missing.
--
--   items = { "<item_key>": { "sent": 8, "returned": 8 }, ... }
--
-- Keys come from lib/laundry-items.ts and are stable; labels live in the app,
-- so renaming a line on the form does not rewrite history.
--
-- NO LOGIN, AND WHY THE THIRD SIGNATURE IS NOT LIKE THE FIRST TWO
--
-- There is no permanent housekeeper. Whoever is working that day records this
-- on their own phone, standing next to the bags, and a password they have
-- never been given is a reason not to record it at all. So `sent` and
-- `returned` are open, and the signature — drawn, not typed — is what makes a
-- count belong to a person.
--
-- That cannot be the whole control: a stranger, or a hurried housekeeper, can
-- sign anything. So the shortfall is checked by someone else. The verify stage
-- is written only through the admin API, behind the staff login and the
-- `housekeeping` permission, which is the separation the paper book got from
-- the manager keeping the book. Same reason a cashier does not count their own
-- till.
--
-- What the open half can cost is bounded: item counts, names and signatures,
-- never a booking or a guest. Writes go through /api/laundry, which is why RLS
-- stays off here and the API is the gate.

CREATE TABLE IF NOT EXISTS laundry_batches (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id       UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,

  -- Which laundry took it. Kept as text with a check rather than an enum:
  -- adding a third vendor should be a one-line change, not a migration that
  -- cannot run inside a transaction.
  vendor            TEXT NOT NULL CHECK (vendor IN ('jj_laundry', 'everyday')),

  sent_date         DATE NOT NULL,
  sent_by           TEXT NOT NULL,
  sent_signature    TEXT NOT NULL,          -- PNG data URL, drawn on the phone
  sent_at           TIMESTAMPTZ DEFAULT now(),

  -- sent → returned → verified. Three stages because three different people
  -- are answerable: who handed the bags over, who counted them back, and who
  -- checked that count against what left.
  status            TEXT NOT NULL DEFAULT 'sent'
                    CHECK (status IN ('sent', 'returned', 'verified')),

  returned_date     DATE,
  received_by       TEXT,
  received_signature TEXT,
  returned_at       TIMESTAMPTZ,

  -- The manager's re-check. Written only by the admin API, so this is the one
  -- stage a phone with the public link cannot forge.
  verified_at       TIMESTAMPTZ,
  verified_by       TEXT,
  -- Set when the manager's own recount disagreed with the housekeeper's, with
  -- the original kept in items.*.returned_reported. A correction that erases
  -- what it corrected is not a check.
  verify_note       TEXT,

  items             JSONB NOT NULL DEFAULT '{}'::jsonb,
  note              TEXT,
  created_at        TIMESTAMPTZ DEFAULT now(),

  -- A returned batch without the who/when of the return is a half-written
  -- record that reads as complete. Either all four are there or it is 'sent'.
  CONSTRAINT laundry_return_complete CHECK (
    status = 'sent' OR (
      returned_date IS NOT NULL AND received_by IS NOT NULL AND received_signature IS NOT NULL
    )
  ),
  CONSTRAINT laundry_verify_complete CHECK (
    status <> 'verified' OR (verified_at IS NOT NULL AND verified_by IS NOT NULL)
  )
);

ALTER TABLE laundry_batches DISABLE ROW LEVEL SECURITY;

-- The list every screen opens with: this property, newest first.
CREATE INDEX IF NOT EXISTS idx_laundry_prop_date
  ON laundry_batches(property_id, sent_date DESC);

-- "What is still out?" — the question the return screen asks on every load.
CREATE INDEX IF NOT EXISTS idx_laundry_open
  ON laundry_batches(property_id, status) WHERE status = 'sent';

-- The manager's queue: counted, not yet checked. Deliberately across both
-- properties, because that is how one person reviews them.
CREATE INDEX IF NOT EXISTS idx_laundry_unverified
  ON laundry_batches(status, returned_date) WHERE status = 'returned';

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.tables
    WHERE table_name = 'laundry_batches')                              AS table_created,
  (SELECT count(*) FROM pg_indexes
    WHERE tablename = 'laundry_batches')                               AS indexes,
  (SELECT count(*) FROM laundry_batches)                               AS rows_now;
