-- 021 — Guest gender (required by TM30 / ตม.30 immigration reporting)
-- M = ชาย (male), F = หญิง (female). Nullable so existing rows stay valid;
-- staff can fill missing genders in the TM30 export preview before download.

ALTER TABLE booking_guests ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE guests         ADD COLUMN IF NOT EXISTS gender TEXT;

-- Optional sanity check: only allow M / F when a value is present.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'booking_guests_gender_chk'
  ) THEN
    ALTER TABLE booking_guests
      ADD CONSTRAINT booking_guests_gender_chk
      CHECK (gender IS NULL OR gender IN ('M', 'F'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guests_gender_chk'
  ) THEN
    ALTER TABLE guests
      ADD CONSTRAINT guests_gender_chk
      CHECK (gender IS NULL OR gender IN ('M', 'F'));
  END IF;
END $$;
