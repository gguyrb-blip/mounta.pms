-- 059 — The housekeeping calendar: one row per property per day.
--
-- Staff have been keeping this in a spreadsheet: for each date and each
-- property, who cleans, what happens with the linen, and a free note. The room
-- numbers in that sheet (OUT/IN) are copied by hand from the bookings, so they
-- go stale the moment a booking moves — the calendar page derives those instead
-- and stores only what no booking can know.
--
-- The housekeeper is free text on purpose. The sheet says "ป้าลักษณ์ (เที่ยง)"
-- — a name AND a shift — and a foreign key to housekeepers would lose the half
-- that tells the next person when to expect them.
CREATE TABLE IF NOT EXISTS public.housekeeping_days (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  day         DATE NOT NULL,
  housekeeper TEXT,
  linen       TEXT,
  note        TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT,
  UNIQUE (property_id, day)
);

CREATE INDEX IF NOT EXISTS idx_hk_days_day ON public.housekeeping_days(day);

-- Reached only through the service role, like the rest of the admin tables.
ALTER TABLE public.housekeeping_days ENABLE ROW LEVEL SECURITY;
