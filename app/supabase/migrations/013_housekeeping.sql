-- 013 — Housekeeping: per-room cleaning status + history log
-- Run this in: Supabase Dashboard → SQL Editor

-- ─── Add cleaning status to rooms ────────────────────────────────────
-- 'clean' = fresh, ready for next guest
-- 'dirty' = needs cleaning (e.g. after check-out)
-- 'cleaning' = housekeeping in progress
-- 'inspection' = clean, awaiting supervisor check
-- 'maintenance' = blocked from sale (repair, etc.)
ALTER TABLE rooms
  ADD COLUMN IF NOT EXISTS clean_status        TEXT NOT NULL DEFAULT 'clean'
    CHECK (clean_status IN ('clean', 'dirty', 'cleaning', 'inspection', 'maintenance')),
  ADD COLUMN IF NOT EXISTS clean_updated_at    TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS clean_updated_by    UUID REFERENCES staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS housekeeping_notes  TEXT;

CREATE INDEX IF NOT EXISTS idx_rooms_clean_status ON rooms(clean_status);

-- ─── History log (so we can see who cleaned what + when) ────────────
CREATE TABLE IF NOT EXISTS room_cleaning_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id       UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  property_id   UUID REFERENCES properties(id) ON DELETE SET NULL,
  from_status   TEXT,
  to_status     TEXT NOT NULL,
  staff_id      UUID REFERENCES staff(id) ON DELETE SET NULL,
  staff_email   TEXT,
  notes         TEXT,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clean_log_room      ON room_cleaning_log(room_id);
CREATE INDEX IF NOT EXISTS idx_clean_log_created   ON room_cleaning_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clean_log_property  ON room_cleaning_log(property_id);

-- ─── Auto-mark room dirty when a booking is checked-out ──────────────
-- Fires when a booking's status transitions to 'checked_out'.
CREATE OR REPLACE FUNCTION mark_room_dirty_on_checkout()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'checked_out' AND (OLD.status IS DISTINCT FROM 'checked_out') AND NEW.room_id IS NOT NULL THEN
    UPDATE rooms
       SET clean_status     = 'dirty',
           clean_updated_at = now()
     WHERE id = NEW.room_id;

    INSERT INTO room_cleaning_log (room_id, property_id, from_status, to_status, notes)
      SELECT NEW.room_id, NEW.property_id, 'clean', 'dirty',
             'Auto-marked dirty after check-out · ' || COALESCE(NEW.booking_ref, NEW.id::text);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_booking_checkout_dirty ON bookings;
CREATE TRIGGER trg_booking_checkout_dirty
  AFTER UPDATE ON bookings
  FOR EACH ROW
  EXECUTE FUNCTION mark_room_dirty_on_checkout();
