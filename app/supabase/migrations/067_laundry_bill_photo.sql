-- 067 — Photo of the laundry's own bill, attached when the bundle is counted back
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- The book already holds our count. This holds theirs.
--
-- JJ Laundry hands over a carbon slip with the bundle, and until now that slip
-- was the half of the record that stayed on paper — so a disagreement about
-- what came back came down to our figure against a slip somebody may or may not
-- still have. Photographed at the door, next to the bags, it is evidence taken
-- at the moment it is cheapest to take and most expensive to reconstruct.
--
-- The path points into the existing private 'receipts' bucket, under a
-- laundry/<batch id>/ prefix — the same bucket the expense receipts use,
-- because it is the same class of thing and a private bucket that already
-- exists needs no one to go and create it.
--
-- Deliberately nullable. The count must never be refused because a slip was not
-- given, was illegible, or the phone would not focus: a return recorded without
-- its bill is worth far more than a return nobody recorded.

ALTER TABLE laundry_batches
  ADD COLUMN IF NOT EXISTS bill_photo_url TEXT;

COMMENT ON COLUMN laundry_batches.bill_photo_url IS
  'Path in the private receipts bucket to a photo of the laundry''s own bill, '
  'taken when the bundle was counted back. NULL when no slip was attached.';

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'laundry_batches' AND column_name = 'bill_photo_url') AS column_added,
  (SELECT count(*) FROM laundry_batches)                                     AS rows_now,
  (SELECT count(*) FROM laundry_batches WHERE bill_photo_url IS NOT NULL)    AS with_bill;
