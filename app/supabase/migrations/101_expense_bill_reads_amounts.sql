-- 101 — The AI bill read also keeps the pre-VAT amount and the VAT, so
-- /project can pre-fill the row's edit form from the bill ("กรอกจากบิล") for
-- an admin to check and save. Backs lib/project-expenses/billread.ts.
--
-- Run in: Supabase Dashboard → SQL Editor, after 096. Safe to run twice.
-- Until it is run, bills are still read and stored, just without these two.
ALTER TABLE expense_bill_reads ADD COLUMN IF NOT EXISTS taxable NUMERIC(14,2);
ALTER TABLE expense_bill_reads ADD COLUMN IF NOT EXISTS vat     NUMERIC(14,2);
