-- 012 — Booking counters (sequential refs) + cancellation tracking
-- Run this in: Supabase Dashboard → SQL Editor

-- ─── booking_counters ─────────────────────────────────────────────────
-- Atomic counter per booking source (used for direct/walk_in sequential refs)
CREATE TABLE IF NOT EXISTS booking_counters (
  source        TEXT PRIMARY KEY,
  current_value INT NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ DEFAULT now()
);

-- Seed counters for direct + walk_in
INSERT INTO booking_counters (source, current_value) VALUES
  ('direct',  0),
  ('walk_in', 0)
ON CONFLICT (source) DO NOTHING;

-- Backfill from existing bookings count
UPDATE booking_counters bc
SET current_value = COALESCE((
  SELECT COUNT(*) FROM bookings b
  WHERE b.booking_source::text = bc.source
), 0)
WHERE bc.source IN ('direct', 'walk_in');

-- ─── Cancellation tracking ───────────────────────────────────────────
-- CXL = cancelled by hotel/property (no-show, overbooking, payment issue, etc.)
-- CXU = cancelled by user/guest (guest changed mind, etc.)
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT CHECK (cancellation_reason IN ('CXL', 'CXU') OR cancellation_reason IS NULL),
  ADD COLUMN IF NOT EXISTS cancellation_notes  TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at        TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_bookings_cancelled_at ON bookings(cancelled_at) WHERE cancelled_at IS NOT NULL;

-- ─── Atomic next-counter RPC ─────────────────────────────────────────
-- Returns the next value atomically (avoids race conditions)
CREATE OR REPLACE FUNCTION next_booking_counter(p_source TEXT)
RETURNS INT AS $$
DECLARE
  v_next INT;
BEGIN
  UPDATE booking_counters
  SET current_value = current_value + 1,
      updated_at    = now()
  WHERE source = p_source
  RETURNING current_value INTO v_next;

  -- Auto-create the counter if missing
  IF v_next IS NULL THEN
    INSERT INTO booking_counters (source, current_value) VALUES (p_source, 1)
    ON CONFLICT (source) DO UPDATE SET current_value = booking_counters.current_value + 1, updated_at = now()
    RETURNING current_value INTO v_next;
  END IF;

  RETURN v_next;
END;
$$ LANGUAGE plpgsql;
