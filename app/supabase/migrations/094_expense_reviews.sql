-- 094 — Expense reviews: what an admin decided about a flagged row in the
-- pre-company expense register (Google Sheet "SANN Project Management").
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run twice.
--
-- WHY ONLY THE DECISION LIVES HERE
--
-- The sheet stays the record of what was spent; /project reads it fresh on
-- every load and re-runs the checks in lib/project-expenses/rules.ts. This
-- table holds only what a person said about one issue on one row: "fixed it",
-- "it's right, here's why", or "delete — it's a duplicate". Copying the rows
-- in would give two registers that drift apart, which is the problem the page
-- exists to fix.
--
-- `signature` is the row's values when the decision was made. If someone later
-- edits that row in the sheet, the page sees the signature no longer matches
-- and puts the issue back in the queue — a confirmation is about the numbers
-- that were confirmed, not about the row ID.
--
-- No org_id: the register belongs to SANN ASCENT, a single company, and lives
-- in a sheet outside the PMS. If /project is ever offered to other tenants it
-- needs a sheet per org first, and the column comes with that.

CREATE TABLE IF NOT EXISTS expense_reviews (
  receipt_id  TEXT NOT NULL,
  issue_code  TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('open', 'fixed', 'confirmed', 'delete')),
  note        TEXT,
  signature   TEXT NOT NULL,
  updated_by  TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (receipt_id, issue_code)
);

-- Read and written only by the service role behind /api/admin/project-review.
ALTER TABLE expense_reviews ENABLE ROW LEVEL SECURITY;
