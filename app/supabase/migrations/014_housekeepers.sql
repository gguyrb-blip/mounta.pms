-- 014 — Housekeepers (PIN-based access, no email/password)
-- Each housekeeper has a 4-digit PIN they enter on mobile to access cleaning checklist.

CREATE TABLE IF NOT EXISTS housekeepers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  pin         TEXT NOT NULL UNIQUE CHECK (pin ~ '^[0-9]{4}$'),
  phone       TEXT,
  active      BOOLEAN NOT NULL DEFAULT true,
  property_ids UUID[] DEFAULT '{}',  -- properties this housekeeper has access to (empty = all)
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_housekeepers_pin    ON housekeepers(pin);
CREATE INDEX IF NOT EXISTS idx_housekeepers_active ON housekeepers(active);

-- Extend room_cleaning_log to track which housekeeper did the cleaning
ALTER TABLE room_cleaning_log
  ADD COLUMN IF NOT EXISTS housekeeper_id   UUID REFERENCES housekeepers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS housekeeper_name TEXT;

-- Failed-attempts log (for rate limiting brute-force PIN guessing)
CREATE TABLE IF NOT EXISTS housekeeper_login_attempts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pin_tried  TEXT,            -- nullable for audit (last 4 digits only)
  ip_address TEXT,
  user_agent TEXT,
  success    BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hk_attempts_ip      ON housekeeper_login_attempts(ip_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hk_attempts_created ON housekeeper_login_attempts(created_at DESC);
