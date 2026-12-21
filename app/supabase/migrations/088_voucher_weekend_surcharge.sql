-- 088 — The 11.11 voucher opens up to Sunday, and buys Friday/Saturday for ฿30
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice.
--
-- WHY
--
-- The campaign shipped as Monday–Thursday, on the reasoning that those are the
-- empty nights. Measuring it says half of that was right and half was not.
-- Thung Sao, 120 nights to 7 Nov 2026, ten dorm beds:
--
--   Mon 25%   Tue 28%   Wed 24%   Thu 21%
--   Fri 51%   Sat 56%   Sun 32%
--
-- Sunday is a weekday wearing a weekend's name — 3.2 beds sold of ten, barely
-- above Monday — and it was shut out for nothing. It opens, at no extra cost.
--
-- Friday and Saturday are the only nights with real demand, so they carry ฿30.
-- Note what that ฿30 is NOT: there is no weekend rate to recover. Every night
-- of the week sells for ฿330–345 here; what differs is how many sell. It is a
-- scarcity premium, nothing else.
--
-- Worth recording alongside, because it decides how much any of this matters:
-- a voucher nets MORE than the channel it displaces. Trip.com pays us ฿275 a
-- night and Booking.com ฿278, after commission, on a ฿337–345 rate. A ฿299
-- voucher paid by PromptPay has no commission and no gateway fee, so it nets
-- ฿299. Opening the weekend is not a sacrifice; it is a better-paying guest in
-- a bed that was going to be empty.

-- Which weekdays cost extra, and how much. Arrays and a number rather than a
-- flag, for the same reason stay_dows is an array: the rule is data, and the
-- next campaign's answer should be a different row rather than a deployment.
ALTER TABLE vouchers
  ADD COLUMN IF NOT EXISTS surcharge_dows   SMALLINT[]    NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS surcharge_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN vouchers.surcharge_dows IS
  'ISO weekdays (1=Mon … 7=Sun) a stay may begin on only if surcharge_amount '
  'is paid. Disjoint from stay_dows: a day is either included or surcharged, '
  'never both.';

-- New vouchers: Sunday to Thursday included, Friday and Saturday for ฿30.
ALTER TABLE vouchers ALTER COLUMN stay_dows SET DEFAULT '{7,1,2,3,4}';

-- Vouchers already sold keep every promise they were sold under and gain the
-- new ones: nobody bought a Monday-to-Thursday voucher and is owed less
-- because of this. Redeemed and cancelled rows are history and stay as they
-- are — rewriting the terms of a stay that already happened would make the
-- audit line disagree with the booking it points at.
UPDATE vouchers
   SET stay_dows        = ARRAY(SELECT DISTINCT unnest(stay_dows || ARRAY[7]::smallint[]) ORDER BY 1),
       surcharge_dows   = '{5,6}',
       surcharge_amount = 30
 WHERE campaign = '11.11'
   AND status IN ('pending', 'active');

-- Proof, one row per rule in force.
SELECT status,
       count(*)                                   AS vouchers,
       array_agg(DISTINCT stay_dows)              AS stay_dows,
       array_agg(DISTINCT surcharge_dows)         AS surcharge_dows,
       array_agg(DISTINCT surcharge_amount)       AS surcharge
  FROM vouchers
 WHERE campaign = '11.11'
 GROUP BY status
 ORDER BY status;
