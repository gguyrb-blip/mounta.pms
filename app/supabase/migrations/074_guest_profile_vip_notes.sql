-- 074 · Guest profiles: a VIP mark and a place for what staff know
--
-- The Guests page has been a list of names with a passport number beside them.
-- What a front desk actually needs from a returning guest is the two things it
-- had nowhere to put:
--
--   is_vip  — the guest you want recognised at the door. A flag, not a tier:
--             tiers need rules, and this property has one desk.
--   notes   — the sentence somebody would otherwise say out loud. "Always asks
--             for the bottom bunk." "Do not put near the stairs." Free text on
--             purpose; a preference worth recording is rarely a dropdown.
--
-- Which bed or room they actually favour is NOT stored here. That is a fact
-- about their stays, and their stays already know it — counting bookings is
-- always right, while a copy of the answer goes stale the moment they change
-- their mind.
--
-- Safe to re-run.

ALTER TABLE guests ADD COLUMN IF NOT EXISTS is_vip   BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS notes    TEXT;
ALTER TABLE guests ADD COLUMN IF NOT EXISTS gender   TEXT;

-- The guests list sorts and filters by these two constantly.
CREATE INDEX IF NOT EXISTS idx_guests_is_vip ON guests(is_vip) WHERE is_vip;
CREATE INDEX IF NOT EXISTS idx_guests_full_name ON guests(lower(full_name));
CREATE INDEX IF NOT EXISTS idx_guests_passport ON guests(passport_number)
  WHERE passport_number IS NOT NULL;

-- Verification — expect: is_vip / notes / gender present, three indexes.
SELECT
  (SELECT count(*) FROM information_schema.columns
     WHERE table_name = 'guests' AND column_name IN ('is_vip', 'notes', 'gender'))  AS new_columns,
  (SELECT count(*) FROM pg_indexes
     WHERE tablename = 'guests'
       AND indexname IN ('idx_guests_is_vip', 'idx_guests_full_name', 'idx_guests_passport')) AS new_indexes,
  (SELECT count(*) FROM guests) AS guest_rows;
