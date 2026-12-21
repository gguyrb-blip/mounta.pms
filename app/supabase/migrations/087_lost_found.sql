-- 087 — Lost property, and the housekeeping notification topic that came with it
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice.
--
-- WHY THIS EXISTS
--
-- A guest leaves a charger behind. The housekeeper finds it on the round,
-- puts it in a drawer, and tells someone — or does not. Two weeks later the
-- guest emails, and the answer depends on whether whoever reads the email
-- happens to remember a conversation about a drawer. There was nowhere to
-- write it down, so it was not written down.
--
-- The columns are the questions the desk actually gets asked: what is it,
-- where was it found, when, who found it, where is it now, and has anybody
-- collected it. A photo because "a black charger" describes every charger.

CREATE TABLE IF NOT EXISTS lost_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id   UUID NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,

  -- What it is, in the finder's own words. No category list: a drop-down of
  -- twelve things is a drop-down somebody files a hair dryer under "other".
  item          TEXT NOT NULL,
  -- Where and how it turned up. Free text beside the structured room link,
  -- because "under the bed in 103" and "on the bench by the gate" are both
  -- the real answer and only one of them is a room.
  found_place   TEXT,
  room_id       UUID REFERENCES rooms(id) ON DELETE SET NULL,
  bed_id        UUID REFERENCES beds(id) ON DELETE SET NULL,
  found_on      DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Bangkok')::date,
  -- A housekeeper when it came from /clean, a staff member when it was
  -- entered at the desk. Kept as a name as well as an id: housekeepers come
  -- and go, and a row that says who found it should still say so afterwards.
  found_by_housekeeper UUID REFERENCES housekeepers(id) ON DELETE SET NULL,
  found_by      TEXT NOT NULL,

  -- Where the thing physically is. The whole point of the record: a note
  -- saying an item exists, without saying which drawer, is a note that costs
  -- somebody ten minutes.
  stored_at     TEXT,
  photo_path    TEXT,                   -- storage key in the private bucket

  -- stored → claimed, or discarded when it is thrown out or given away.
  status        TEXT NOT NULL DEFAULT 'stored'
                CHECK (status IN ('stored', 'claimed', 'discarded')),
  claimed_at    TIMESTAMPTZ,
  claimed_by    TEXT,                   -- who collected it, as they gave it
  claimed_note  TEXT,
  -- Optional: the stay it probably belongs to, when somebody can tell.
  booking_id    UUID REFERENCES bookings(id) ON DELETE SET NULL,

  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- An item marked collected with no date is one nobody can answer a question
  -- about later, which is the only reason the row exists.
  CONSTRAINT lost_item_claimed_complete CHECK (
    status <> 'claimed' OR claimed_at IS NOT NULL
  )
);

-- The list everyone opens: this property, newest find first.
CREATE INDEX IF NOT EXISTS idx_lost_items_prop
  ON lost_items(property_id, found_on DESC);
-- "What is still in the drawer?" — the question the status column exists for.
CREATE INDEX IF NOT EXISTS idx_lost_items_open
  ON lost_items(found_on) WHERE status = 'stored';

-- Written only through /api/admin/lost-found and /api/clean/lost-found, both
-- behind a login — the same arrangement laundry_batches and laundry_bills use.
ALTER TABLE lost_items DISABLE ROW LEVEL SECURITY;

-- Photos. Private: these are strangers' belongings, often with a name or a
-- screen visible, and a public URL is forever. Served as short-lived signed
-- links from the two routes above.
INSERT INTO storage.buckets (id, name, public)
VALUES ('lost-found', 'lost-found', false)
ON CONFLICT (id) DO NOTHING;

-- ── The housekeeping notification topic ──────────────────────────────────
--
-- /clean was a one-way street: a guest's request pushed to the housekeeper's
-- phone, and nothing she did came back. The new topic carries a unit taken out
-- of service, a supply report, a found item and the round finishing.
--
-- Backfilled onto the staff phones that already exist, because a new topic is
-- off by default and the owner asked for these notifications — leaving them to
-- discover a new tick-box would mean the feature silently does nothing, which
-- is exactly how the housekeeper push sat unused for eleven days.
-- Housekeeper subscriptions are untouched: lib/push restricts them to
-- cleaning and checkout, and this topic is the desk's.
UPDATE push_subscriptions
   SET topics = topics || ARRAY['housekeeping']
 WHERE staff_id IS NOT NULL
   AND NOT (topics @> ARRAY['housekeeping']);

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.tables
    WHERE table_name = 'lost_items')                                      AS table_created,
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'lost_items')                                      AS columns,
  (SELECT count(*) FROM storage.buckets WHERE id = 'lost-found')          AS bucket,
  (SELECT count(*) FROM push_subscriptions
    WHERE staff_id IS NOT NULL AND topics @> ARRAY['housekeeping'])       AS staff_phones_on_housekeeping;
