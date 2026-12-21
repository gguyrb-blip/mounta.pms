-- 005 — Staff authentication & role-based access control
-- Run this in: Supabase Dashboard → SQL Editor
-- Uses Supabase Auth (auth.users) for password storage + sessions

-- ─── staff profile + permissions ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS staff (
  id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name       TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE,
  phone           TEXT,
  role            TEXT NOT NULL DEFAULT 'staff'
                    CHECK (role IN ('owner', 'manager', 'staff', 'housekeeper')),
  permissions     JSONB DEFAULT '{}'::jsonb,  -- {"bookings":true,"revenue":false,...}
  property_ids    UUID[] DEFAULT '{}',        -- empty = all properties
  active          BOOLEAN DEFAULT true,
  last_login_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_email ON staff(email);
CREATE INDEX IF NOT EXISTS idx_staff_role  ON staff(role);

-- ─── activity log (audit trail) ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS staff_activity_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id      UUID REFERENCES staff(id) ON DELETE SET NULL,
  staff_email   TEXT,                       -- kept even if staff deleted
  action        TEXT NOT NULL,              -- 'login','booking.create','staff.update'
  target_type   TEXT,                       -- 'booking','guest','staff','property'
  target_id     TEXT,
  meta          JSONB DEFAULT '{}'::jsonb,  -- extra context
  ip_address    TEXT,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_staff   ON staff_activity_log(staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_created ON staff_activity_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_action  ON staff_activity_log(action, created_at DESC);

-- ─── RLS ──────────────────────────────────────────────────────────────
ALTER TABLE staff               ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_activity_log  ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if rerunning
DROP POLICY IF EXISTS "service_role full access on staff" ON staff;
DROP POLICY IF EXISTS "staff can read self" ON staff;
DROP POLICY IF EXISTS "service_role full access on activity" ON staff_activity_log;

-- Service role (server APIs) gets full access
CREATE POLICY "service_role full access on staff"
  ON staff FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "service_role full access on activity"
  ON staff_activity_log FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- Authenticated users can read their own staff record
CREATE POLICY "staff can read self"
  ON staff FOR SELECT TO authenticated
  USING (auth.uid() = id);

-- ─── updated_at trigger ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_staff_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS staff_updated_at ON staff;
CREATE TRIGGER staff_updated_at
  BEFORE UPDATE ON staff
  FOR EACH ROW EXECUTE FUNCTION update_staff_updated_at();
