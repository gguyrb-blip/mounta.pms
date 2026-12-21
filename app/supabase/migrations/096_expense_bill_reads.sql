-- 096 — What Claude read off each bill of the pre-company register, and
-- whether the shop name in the sheet matches it. Backs "AI อ่านบิล" on
-- /project (lib/project-expenses/billread.ts).
--
-- Run in: Supabase Dashboard → SQL Editor, after 095. Safe to run twice.
--
-- One row per receipt. source_sig is the Source File the read was made from:
-- if someone points the row at a different bill, the read no longer applies
-- and the row is read again. The verdict is stored, not recomputed, because
-- "same shop, misspelled" versus "a different shop" is the model's judgement
-- of the picture; what the page does compute fresh is whether the sheet has
-- since been corrected to the suggested name.
--
-- No org_id: like 094/095 this belongs to SANN ASCENT's own register.
CREATE TABLE IF NOT EXISTS expense_bill_reads (
  receipt_id        TEXT PRIMARY KEY,
  source_sig        TEXT NOT NULL,
  kind              TEXT,
  vendor_on_bill    TEXT,
  vendor_tax_id     TEXT,
  document_no       TEXT,
  document_date     DATE,
  total             NUMERIC(14,2),
  verdict           TEXT CHECK (verdict IN ('match', 'spelling', 'different', 'unreadable')),
  suggested_vendor  TEXT,
  confidence        TEXT CHECK (confidence IN ('high', 'medium', 'low')),
  reason            TEXT,
  -- Set instead of the fields above when the bill could not be fetched or read.
  error             TEXT,
  model             TEXT,
  read_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE expense_bill_reads ENABLE ROW LEVEL SECURITY;
