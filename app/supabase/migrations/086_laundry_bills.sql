-- 086 — The laundry's invoice, as a thing we keep rather than a date range we guess
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- WHY THIS EXISTS
--
-- The monthly figure was computed by filing every batch into the calendar
-- month of one of its dates, and then compared against the shop's invoice. It
-- never matched, and in November 2026 we found out why: the shop's billing
-- cycle is not a calendar month. Fitting the real October invoices against
-- every possible window gave, per property:
--
--   ลีการ์เดนท์  28 Sep → 22 Oct   10 batches   4 pieces out
--   ทุ่งเสา      27 Sep → 29 Oct   18 batches  14 pieces out
--
-- against 8–51 pieces out for any whole-month rule. Two different windows, in
-- the same month, from the same shop. No date rule can reproduce that, because
-- the shop is not applying one — it bills what it has finished and delivered
-- by the time it writes the invoice.
--
-- So stop guessing. A bill is the batches somebody ticked off against the
-- paper in their hand, and the total is their sum. That is also the only
-- version a person can defend to the shop: "these fifteen collections, this
-- total" is an argument; "our software says October" is not.
--
-- PAYING
--
-- The second half of the request, and the reason the row has a life after it
-- is created: the shop sends the invoice, somebody pays it, and until now
-- nothing recorded that. An unpaid bill from six weeks ago is exactly the
-- thing that goes unnoticed, so `paid_at` is nullable and the admin screen
-- sorts on it.

CREATE TABLE IF NOT EXISTS laundry_bills (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id   UUID NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,

  -- Which laundry. Same check as laundry_batches, and a bill may only hold
  -- batches of its own vendor — enforced in the API, not here, because the
  -- rule is about the rows it gathers rather than this row's own shape.
  vendor        TEXT NOT NULL CHECK (vendor IN ('jj_laundry', 'everyday')),

  -- What the paper says. `ref` is the shop's own invoice number when it has
  -- one; `bill_date` is the date printed on it, which is what everybody will
  -- call the bill in conversation.
  ref           TEXT,
  bill_date     DATE NOT NULL,

  -- The amount WE computed from the batches, and the amount the shop actually
  -- asked for. Kept apart on purpose: when they differ, that difference is the
  -- whole point of having checked, and a single column would hide it.
  amount_ours   NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_billed NUMERIC(12,2),

  -- open → paid. No "sent" or "approved" stage: the hostel is three people and
  -- a stage nobody updates is worse than no stage at all.
  status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'void')),
  paid_at       TIMESTAMPTZ,
  paid_by       TEXT,
  paid_method   TEXT,          -- cash | transfer | …, free text; the shop takes both

  note          TEXT,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- A paid bill with no date is a bill nobody can reconcile against the bank.
  CONSTRAINT laundry_bill_paid_complete CHECK (
    status <> 'paid' OR paid_at IS NOT NULL
  )
);

-- Which bill a batch was put on. NULL means not billed yet, which is the
-- state every existing row starts in and the state the picker lists.
ALTER TABLE laundry_batches
  ADD COLUMN IF NOT EXISTS bill_id UUID REFERENCES laundry_bills(id) ON DELETE SET NULL;

COMMENT ON COLUMN laundry_batches.bill_id IS
  'The laundry_bills row this batch was invoiced on. NULL = not yet billed. '
  'A batch belongs to at most one bill; the month a batch falls in is no '
  'longer inferred from its dates.';

-- Written only through /api/admin/laundry/bills, behind the staff login and
-- the housekeeping permission — the same arrangement laundry_batches uses.
ALTER TABLE laundry_bills DISABLE ROW LEVEL SECURITY;

-- The screen's own list: this property, newest bill first.
CREATE INDEX IF NOT EXISTS idx_laundry_bills_prop
  ON laundry_bills(property_id, bill_date DESC);
-- "What have we not paid?" — the question the whole status column exists for.
CREATE INDEX IF NOT EXISTS idx_laundry_bills_open
  ON laundry_bills(status, bill_date) WHERE status = 'open';
-- The picker: batches with no bill yet.
CREATE INDEX IF NOT EXISTS idx_laundry_batches_unbilled
  ON laundry_batches(property_id, sent_date) WHERE bill_id IS NULL;
-- Reading one bill's batches back.
CREATE INDEX IF NOT EXISTS idx_laundry_batches_bill
  ON laundry_batches(bill_id) WHERE bill_id IS NOT NULL;

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.tables
    WHERE table_name = 'laundry_bills')                                   AS table_created,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'laundry_bills')                                   AS bill_columns,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'laundry_batches' AND column_name = 'bill_id')     AS batch_link,
  (SELECT count(*) FROM laundry_batches WHERE bill_id IS NULL)            AS unbilled_now;
