-- 089 — One party, however many reservation numbers the channel gave it.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice.
--
-- WHY
--
-- A Malaysian family took rooms 111 and 112 at Thung Sao for the night of
-- 8 Nov 2026. Trip.com sold it as ONE transaction and handed us TWO
-- reservation numbers:
--
--   SANN00820  room 111  1433815742314541  "BINTI NORAZMI/EZZATY ASMAA"
--   SANN00821  room 112  1433815742341345  "BINTI NORAZMI/EZZATY ASMAA"
--
-- The stay pass groups a party by shared reservation number, falling back to a
-- shared guest record. Neither matched: the numbers differ, and the two
-- bookings landed on two different `guests` rows. So the family checked in,
-- opened their pass, and were shown the key box for 111 only. The code for 112
-- existed and was reachable by nobody — SANN00821 had no checkin_form_token at
-- all, so there was not even a second link the desk could have sent.
--
-- Two things were missing, and this adds the one the database owes:
--
--   · a place for the desk to say "these are together", for the cases no rule
--     can see — a walk-in family, two bookings made on different channels, a
--     guest who rang up and added a room.
--   · the automatic rule itself lives in lib/booking-group.ts, not here, so it
--     can be corrected without a migration.
--
-- HOW party_id BEHAVES
--
--   NULL          the automatic rule decides (reservation number, or the same
--                 OTA name at the same property for the same nights).
--   set           authoritative. The party is exactly the bookings carrying
--                 this id, and the automatic rule is not consulted.
--
-- That second line is what makes "these are NOT together" expressible: give
-- each booking its own fresh party_id and they can never be merged again. A
-- nullable column with no sentinel values, and no second flag to keep in step.

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS party_id UUID;

COMMENT ON COLUMN bookings.party_id IS
  'Bookings travelling together, set by staff. NULL = let lib/booking-group '
  'decide automatically. Set = authoritative, and the automatic rule is '
  'skipped — so giving two bookings separate ids keeps them apart for good.';

-- Partial: the overwhelming majority are NULL and never looked up by this.
CREATE INDEX IF NOT EXISTS idx_bookings_party
  ON bookings(party_id) WHERE party_id IS NOT NULL;

-- Every stay needs a pass of its own, whether or not anyone opened it.
--
-- SANN00821 had no token because a token is minted lazily — the guest who
-- looks their booking up gets one, and nobody looked this one up. The pass is
-- how a guest reads their door code and their key box, so a stay without one
-- is a stay we cannot hand anything to. Backfill the ones still running; past
-- stays are left alone, since a token for a stay that ended opens nothing.
UPDATE bookings
   SET checkin_form_token = booking_ref || '-' || encode(gen_random_bytes(12), 'hex')
 WHERE checkin_form_token IS NULL
   AND status IN ('confirmed', 'checked_in')
   AND check_out_date >= (now() AT TIME ZONE 'Asia/Bangkok')::date;

-- Proof.
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'bookings' AND column_name = 'party_id')          AS party_id_column,
  (SELECT count(*) FROM bookings WHERE party_id IS NOT NULL)             AS bookings_in_a_set_party,
  (SELECT count(*) FROM bookings
    WHERE checkin_form_token IS NULL
      AND status IN ('confirmed', 'checked_in')
      AND check_out_date >= (now() AT TIME ZONE 'Asia/Bangkok')::date)   AS live_stays_still_without_a_pass;
