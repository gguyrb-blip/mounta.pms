-- 090 — The campaign stops being a constant in the source.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice.
--
-- WHY
--
-- Everything about 11.11 — the price, the nights it may be used on, when it
-- goes on sale and when it stops — lived in CAMPAIGN in lib/vouchers.ts. That
-- was fine while nobody needed to change it, and it stopped being fine on
-- 9 Nov 2026: the owner wanted to walk the purchase with real money before
-- launch, and the only way through was to edit a date in TypeScript, commit,
-- push, wait for a build, then do it all again in reverse. Two deployments to
-- move one day.
--
-- The same thing will be true of the next campaign, and of every price change
-- and every extension. So it moves into a row.
--
-- WHAT DOES NOT MOVE
--
-- The rules a voucher was SOLD under already travel on the voucher itself —
-- stay_dows, surcharge_dows, surcharge_amount and expires_on are columns on
-- `vouchers`, copied in at purchase. That is what let SV-7FPN-A8DY keep its
-- Friday after the weekend surcharge was withdrawn from the campaign hours
-- later. Editing a campaign changes what the NEXT buyer gets and never what
-- somebody has already paid for. Nothing in this migration weakens that; it
-- only moves where the next buyer's terms are read from.
CREATE TABLE IF NOT EXISTS campaigns (
  key             TEXT PRIMARY KEY,          -- '11.11'
  name            TEXT NOT NULL,
  property_slug   TEXT NOT NULL,
  face_value      NUMERIC(12,2) NOT NULL,
  price           NUMERIC(12,2) NOT NULL,
  -- ISO weekdays, 1 = Mon … 7 = Sun.
  stay_dows       SMALLINT[]    NOT NULL DEFAULT '{}',
  surcharge_dows  SMALLINT[]    NOT NULL DEFAULT '{}',
  surcharge_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  expires_on      DATE NOT NULL,
  sales_open_at   DATE NOT NULL,
  sales_close_at  DATE NOT NULL,
  max_per_order   SMALLINT NOT NULL DEFAULT 10,
  -- The off switch that does not require editing dates.
  --
  -- Closing a sale by moving sales_close_at into the past loses the real
  -- window, and whoever reopens it has to remember what the dates were. This
  -- is a separate, reversible decision: false means closed NOW, whatever the
  -- dates say, and turning it back on restores the campaign as planned.
  enabled         BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE campaigns DISABLE ROW LEVEL SECURITY;

COMMENT ON COLUMN campaigns.enabled IS
  'Master switch. false closes the sale immediately without touching the '
  'planned dates, so it can be reopened exactly as it was.';
COMMENT ON COLUMN campaigns.stay_dows IS
  'ISO weekdays (1=Mon … 7=Sun) a stay may begin on. Copied onto each voucher '
  'at purchase — changing it here never alters a voucher already sold.';

-- The 11.11 campaign exactly as the code has it today, so the switch-over
-- changes no behaviour at all. If this row is missing the application falls
-- back to the constant, which means a database that has not run this migration
-- keeps working unchanged.
INSERT INTO campaigns (
  key, name, property_slug, face_value, price,
  stay_dows, surcharge_dows, surcharge_amount,
  expires_on, sales_open_at, sales_close_at, max_per_order, enabled
) VALUES (
  '11.11', '11.11 Super Sale', 'thungsao', 350, 299,
  '{7,1,2,3,4}', '{}', 0,
  '2027-03-31', '2026-11-10', '2026-11-16', 10, true
)
ON CONFLICT (key) DO NOTHING;

-- Proof.
SELECT key, name, price, face_value, stay_dows, surcharge_dows, surcharge_amount,
       sales_open_at, sales_close_at, expires_on, max_per_order, enabled
  FROM campaigns ORDER BY key;
