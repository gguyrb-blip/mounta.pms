-- 027 — Director-paid expenses (กรรมการสำรองจ่าย)
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Before the bank account was opened, some expenses were paid personally by a
-- director and will be reimbursed later. Such an expense still hits the P&L
-- (it's a real cost) but must NOT reduce the company bank balance until the
-- director is reimbursed.

-- Who fronted the cash: 'bank' (company account) or a director key.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS paid_by TEXT DEFAULT 'bank';

-- A cash_entries row tagged with a director (and direction 'out') is a
-- reimbursement that clears that director's payable.
ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS director TEXT;
