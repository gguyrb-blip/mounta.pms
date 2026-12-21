-- 077 — monthly key box combinations, with a history.
--
-- The twelve boxes at Thungsao were set by hand and carried a pattern anyone
-- could finish from one example (box 105 → 1805, box 106 → 1906, …). The Stay
-- Pass tells dorm guests to lock their valuables in those boxes, so the pattern
-- was the difference between that instruction being true and being decoration.
--
-- Codes are now drawn at random once a month. This table is what makes that
-- safe to run:
--
--   * a proposal exists BEFORE it is live. Twelve mechanical locks do not
--     change themselves, so `codes` is written when staff generate the set and
--     `applied_at` is stamped only when someone has walked the corridor and
--     actually turned the dials. Between those two moments the guest-facing
--     code is still the old one, which is still the one that opens the box.
--   * the history answers "what was bed 105's code in September", which is the
--     question that gets asked when something goes missing and nobody can say
--     who could open what.
--
-- `codes` is a JSON array of
--   { kind: 'bed'|'room', id, label, name, previous, code }
-- rather than a child table: a rotation is read and written whole, never one
-- box at a time, and keeping it in one row means a half-applied set cannot
-- exist.
CREATE TABLE IF NOT EXISTS key_box_rotations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id   UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  -- The month the codes are FOR, YYYY-MM.
  month         TEXT NOT NULL,
  codes         JSONB NOT NULL,
  generated_at  TIMESTAMPTZ DEFAULT now(),
  generated_by  UUID,
  applied_at    TIMESTAMPTZ,
  applied_by    UUID,
  created_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE (property_id, month)
);

CREATE INDEX IF NOT EXISTS idx_key_box_rotations_property_month
  ON key_box_rotations(property_id, month DESC);

-- service_role accesses via the API, as every other table here does. These are
-- live combinations: lib/audit already redacts key_box_code from the activity
-- log, and nothing outside /api/admin/key-boxes should read this table.
ALTER TABLE key_box_rotations DISABLE ROW LEVEL SECURITY;
