-- 007 — Travel Agents segment + agent profiles
-- Run this in: Supabase Dashboard → SQL Editor
--
-- Adds:
--   1. 'travel_agent' value to booking_source enum
--   2. agents table for TA profile management
--   3. agent_id / commission / voucher columns on bookings

-- ─── 1) Add travel_agent to booking_source enum ──────────────────────
ALTER TYPE booking_source ADD VALUE IF NOT EXISTS 'travel_agent';

-- ─── 2) agents table ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,                  -- display name (e.g. "Hat Yai Tours")
  company_name    TEXT,                           -- full legal name
  contact_person  TEXT,                           -- main contact
  phone           TEXT,
  email           TEXT,
  address         TEXT,
  tax_id          TEXT,                           -- for invoicing
  commission_rate NUMERIC(5,2) DEFAULT 10.00,     -- % commission
  payment_terms   TEXT DEFAULT 'Net 30',          -- e.g. "Net 30", "On check-out"
  notes           TEXT,
  active          BOOLEAN DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agents_name   ON agents(name);
CREATE INDEX IF NOT EXISTS idx_agents_active ON agents(active);

-- ─── 3) Link bookings to agents (nullable — only TA bookings) ────────
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS agent_id                UUID REFERENCES agents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS agent_commission_amount NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS agent_voucher_number    TEXT;

CREATE INDEX IF NOT EXISTS idx_bookings_agent ON bookings(agent_id);

-- ─── RLS ─────────────────────────────────────────────────────────────
ALTER TABLE agents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role full access on agents" ON agents;
CREATE POLICY "service_role full access on agents"
  ON agents FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- ─── updated_at trigger ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_agents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS agents_updated_at ON agents;
CREATE TRIGGER agents_updated_at
  BEFORE UPDATE ON agents
  FOR EACH ROW EXECUTE FUNCTION update_agents_updated_at();
