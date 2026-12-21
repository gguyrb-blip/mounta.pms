-- 093 — 11.11 vouchers are Sunday to Thursday only. Friday and Saturday, no.
-- Run in: Supabase Dashboard → SQL Editor. Safe to run twice.
--
-- WHY
--
-- Migration 088 let 11.11 vouchers buy a Friday or Saturday night for ฿30 and
-- wrote that rule onto every voucher unsold-or-unspent at the time
-- (surcharge_dows = {5,6}, surcharge_amount = 30). The owner withdrew it on
-- 9 Nov 2026, but only from the CAMPAIGN — the rule a voucher is sold under
-- travels on the voucher row, so the few vouchers sold between 088 and the
-- withdrawal (the owner's own test purchases, e.g. SV-7FPN-A8DY) kept their
-- Friday, and the redeem page kept offering it to them.
--
-- On 15 Nov 2026 the owner settled it: an 11.11 voucher is not valid on a
-- Friday or Saturday night, for anyone. The sale page has always said so
-- ("คืนวันศุกร์และเสาร์ใช้ Voucher นี้ไม่ได้"), so this brings the last
-- vouchers in line with what was advertised rather than taking anything back
-- from a buyer who was promised it.
--
-- Redeemed and cancelled rows are history and are left exactly as they are.
-- Nothing in the code changes: the redeem endpoint already refuses a night
-- that is neither in stay_dows nor in surcharge_dows.

-- 1 · LOOK FIRST. Every unspent 11.11 voucher that can still buy a weekend.
--     If a code here belongs to a real customer rather than a test purchase,
--     stop and talk to them before running step 2.
--     The SQL Editor shows only the LAST result of a run, so select just this
--     statement and run it on its own first; then run the whole file.
SELECT code, status, buyer_name, created_at, stay_dows, surcharge_dows, surcharge_amount
  FROM vouchers
 WHERE campaign = '11.11'
   AND status IN ('pending', 'active')
   AND (cardinality(surcharge_dows) > 0 OR surcharge_amount > 0)
 ORDER BY created_at;

-- 2 · Take the weekend off them.
UPDATE vouchers
   SET surcharge_dows   = '{}',
       surcharge_amount = 0
 WHERE campaign = '11.11'
   AND status IN ('pending', 'active')
   AND (cardinality(surcharge_dows) > 0 OR surcharge_amount > 0);

-- 3 · And make sure the campaign itself sells none (it should already).
UPDATE campaigns
   SET surcharge_dows = '{}', surcharge_amount = 0
 WHERE key = '11.11'
   AND (cardinality(surcharge_dows) > 0 OR surcharge_amount > 0);

-- 4 · Proof: one row per rule now in force. Every pending/active row should
--     show surcharge_dows {} and surcharge 0.
--     The arrays are aggregated as text: array_agg over an array column fails
--     ("cannot accumulate empty arrays") the moment one of them is '{}', which
--     is exactly the state step 2 leaves them in.
SELECT status,
       count(*)                                  AS vouchers,
       string_agg(DISTINCT stay_dows::text, ' ')      AS stay_dows,
       string_agg(DISTINCT surcharge_dows::text, ' ') AS surcharge_dows,
       string_agg(DISTINCT surcharge_amount::text, ' ') AS surcharge
  FROM vouchers
 WHERE campaign = '11.11'
 GROUP BY status
 ORDER BY status;

-- 5 · Thung Sao checks in at 15:00 (owner, 15 Nov 2026). The voucher email and
--     the redeem page read this column, so if it says 14:00 they will too.
SELECT slug, check_in_time, check_out_time FROM properties WHERE slug = 'thungsao';
-- If check_in_time is not 15:00:00, fix it in Admin → Settings, or:
-- UPDATE properties SET check_in_time = '15:00' WHERE slug = 'thungsao';
