-- 018 — Travel Agent self-booking portal
-- Run this in: Supabase Dashboard → SQL Editor
--
-- net_rate     = flat nightly rate (THB) the agent pays us (we set it per agent)
-- access_code  = login code for the TA portal at /agent
-- portal_enabled = allow this agent to self-book

ALTER TABLE agents
  ADD COLUMN IF NOT EXISTS net_rate       NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS access_code    TEXT,
  ADD COLUMN IF NOT EXISTS portal_enabled BOOLEAN NOT NULL DEFAULT true;

-- Unique access code (only when set)
CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_access_code ON agents(access_code) WHERE access_code IS NOT NULL;

-- Failed login attempts (rate limiting)
CREATE TABLE IF NOT EXISTS agent_login_attempts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code_tried TEXT,
  ip_address TEXT,
  success    BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_attempts_ip ON agent_login_attempts(ip_address, created_at DESC);

ALTER TABLE agent_login_attempts DISABLE ROW LEVEL SECURITY;
