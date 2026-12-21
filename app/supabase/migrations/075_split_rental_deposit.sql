-- 075 — split the rental deposit out of Thungsao's rent rows.
--
-- The Thungsao lease took its security deposit as three instalments of 16,000
-- and each one was paid together with that month's rent, so all three went in
-- as a single 32,000 'rent' row with the deposit mentioned only in the note:
--
--   2026-07-05  32,000  "ค่าเช่า SANN Thungsao Hostel เดือน 7 + เงินมัดจำ 16,000.-"
--   2026-08-05  32,000  "ค่าเช่า Sann Thungsao เดือนสิงหา + มัดจำงวดที่ 2"
--   2026-09-05  32,000  "ค่าเช่าเดือนกันยายน + เงินประกันงวดที่ 3 งวดสุดท้าย"
--
-- A deposit comes back at the end of the lease, so the business still owns it:
-- it is a non-current ASSET held by the landlord, not a cost of trading. Booked
-- as rent it overstated expenses by 48,000 and made the hostel's first three
-- months read as a 18,003 loss when they were a 29,997 profit.
--
-- This splits each row in two — rent 16,000, deposit 16,000 — against the new
-- 'deposit' category, which lib/expense-categories marks `capital: true` so it
-- is kept out of every profit figure while cash-flow and bank-balance reports
-- still count it. The cash that left the bank is unchanged: 32,000 a month.
--
-- Safe to run twice: the insert skips a month that already has its deposit row,
-- and the update only matches a rent row still sitting at 32,000.

BEGIN;

-- The deposit rows, derived from the rent rows they were buried in so the date,
-- property, payer and author all carry across. The original note is quoted
-- inside the new one — the wording is the evidence that this split is right,
-- and rewriting the rent note below would otherwise destroy it.
INSERT INTO expenses (property_id, date, category, amount, vendor, note, paid_by, created_by)
SELECT
  e.property_id,
  e.date,
  'deposit',
  16000,
  e.vendor,
  'เงินประกันการเช่า งวดที่ '
    || CASE e.date WHEN DATE '2026-07-05' THEN '1 จาก 3'
                   WHEN DATE '2026-08-05' THEN '2 จาก 3'
                   ELSE '3 จาก 3 (งวดสุดท้าย)' END
    || ' · แยกออกจากบรรทัดค่าเช่าเดิมที่บันทึกรวมกันไว้: "' || COALESCE(e.note, '') || '"',
  e.paid_by,
  e.created_by
FROM expenses e
WHERE e.category = 'rent'
  AND e.amount = 32000
  AND e.property_id = (SELECT id FROM properties WHERE slug = 'thungsao')
  AND e.date IN (DATE '2026-07-05', DATE '2026-08-05', DATE '2026-09-05')
  AND NOT EXISTS (
    SELECT 1 FROM expenses d
    WHERE d.category = 'deposit' AND d.date = e.date AND d.property_id = e.property_id
  );

-- Now the rent rows carry rent only. The note is rewritten because a 16,000 row
-- still saying "+ เงินมัดจำ 16,000" would be a lie about its own amount.
UPDATE expenses e
SET amount = 16000,
    note = 'ค่าเช่า SANN Thungsao Hostel เดือน'
      || CASE e.date WHEN DATE '2026-07-05' THEN 'กรกฎาคม'
                     WHEN DATE '2026-08-05' THEN 'สิงหาคม'
                     ELSE 'กันยายน' END
      || ' 2569'
WHERE e.category = 'rent'
  AND e.amount = 32000
  AND e.property_id = (SELECT id FROM properties WHERE slug = 'thungsao')
  AND e.date IN (DATE '2026-07-05', DATE '2026-08-05', DATE '2026-09-05')
  AND EXISTS (
    SELECT 1 FROM expenses d
    WHERE d.category = 'deposit' AND d.date = e.date AND d.property_id = e.property_id
  );

COMMIT;

-- Check: 3 rent rows at 16,000, 3 deposit rows at 16,000, 96,000 total — the
-- same cash as before, now on the right side of the books.
--
--   SELECT category, COUNT(*), SUM(amount)
--   FROM expenses
--   WHERE property_id = (SELECT id FROM properties WHERE slug = 'thungsao')
--     AND category IN ('rent', 'deposit')
--   GROUP BY category;
