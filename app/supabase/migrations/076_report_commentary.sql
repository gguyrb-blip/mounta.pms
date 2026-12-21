-- 076 — somewhere to keep what the manager wrote.
--
-- The Manager Report's numbers come from the records; its three commentary
-- boxes — what happened, why, and what we will do — come from a person, and
-- had nowhere to live. A report whose explanation is lost the moment the page
-- is closed is a dashboard with extra steps.
--
-- One row per month per scope. `scope` is a property id, or the literal
-- 'all' for the company-wide report, so the group commentary and each
-- property's own are kept apart rather than overwriting each other.
CREATE TABLE IF NOT EXISTS report_commentary (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope       TEXT NOT NULL,            -- property id, or 'all'
  month       TEXT NOT NULL,            -- YYYY-MM
  happened    TEXT,
  why         TEXT,
  actions     TEXT,
  prepared_by TEXT,
  prepared_on DATE,
  updated_by  UUID,
  updated_at  TIMESTAMPTZ DEFAULT now(),
  created_at  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (scope, month)
);

CREATE INDEX IF NOT EXISTS idx_report_commentary_month ON report_commentary(month);

-- service_role accesses via the API, as every other table here does.
ALTER TABLE report_commentary DISABLE ROW LEVEL SECURITY;
