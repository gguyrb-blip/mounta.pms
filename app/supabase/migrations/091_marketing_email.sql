-- 091 — Marketing email: the send, the people, and the ones who said stop.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block, and safe
-- to run twice.
--
-- WHY THREE TABLES AND NOT ONE
--
-- A send, the people in it, and an opt-out are three different lifetimes. A
-- campaign is finished and never changes again. A recipient row keeps changing
-- for days as the webhooks arrive. An opt-out outlives every campaign there
-- will ever be and must be consulted before any of them — which is exactly why
-- it is not a column on `guests`: somebody can unsubscribe with an address we
-- have never seen attached to a guest record, and that still has to stick.

-- ── the send ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS email_campaigns (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  subject     TEXT NOT NULL,
  -- Which list this was built from, kept for the record. The audience is
  -- resolved ONCE, when the campaign is created, and frozen into
  -- email_recipients. Re-running a segment query at send time would mean a
  -- guest who checked out this morning silently joins a send already half
  -- delivered, and the counts would never add up.
  segment     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'draft'
              CHECK (status IN ('draft', 'sending', 'sent', 'cancelled')),
  created_by  TEXT,
  created_at  TIMESTAMPTZ DEFAULT now(),
  started_at  TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);

-- ── one row per person per send ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS email_recipients (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id   UUID NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
  guest_id      UUID REFERENCES guests(id) ON DELETE SET NULL,
  email         TEXT NOT NULL,
  name          TEXT,
  -- The secret in the link. Everything a recipient can do without logging in
  -- — unsubscribing, being counted as a click — happens through this, so it
  -- is random rather than derived from the address: an unsubscribe link you
  -- can guess from somebody's email is an unsubscribe link anybody can press
  -- on their behalf.
  token         TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  status        TEXT NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','sent','delivered','bounced','complained','failed','skipped')),
  -- Resend's id for the message, so a webhook can find its way back here.
  provider_id   TEXT,
  error         TEXT,
  sent_at       TIMESTAMPTZ,
  delivered_at  TIMESTAMPTZ,
  -- Opens are recorded but must not be believed: Apple Mail Privacy
  -- Protection fetches the tracking pixel for every message whether or not a
  -- human looked at it, and Gmail proxies images as well. Clicks are the
  -- honest signal, which is why they have their own column and their own
  -- route rather than being folded into one "engaged" flag.
  opened_at     TIMESTAMPTZ,
  clicked_at    TIMESTAMPTZ,
  click_count   INTEGER NOT NULL DEFAULT 0,
  -- Set when a voucher order is created by somebody who arrived on this
  -- recipient's link. The only number in here that is money.
  converted_at  TIMESTAMPTZ,
  order_ref     TEXT,
  created_at    TIMESTAMPTZ DEFAULT now(),
  UNIQUE (campaign_id, email)
);

CREATE INDEX IF NOT EXISTS idx_email_recipients_campaign ON email_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_email_recipients_token    ON email_recipients(token);
CREATE INDEX IF NOT EXISTS idx_email_recipients_provider ON email_recipients(provider_id)
  WHERE provider_id IS NOT NULL;

-- ── the ones who said stop ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS email_optouts (
  email       TEXT PRIMARY KEY,
  reason      TEXT,                       -- 'unsubscribed' | 'bounced' | 'complained' | 'manual'
  campaign_id UUID REFERENCES email_campaigns(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE email_optouts IS
  'Checked before every marketing send. Holds unsubscribes AND hard bounces '
  'and spam complaints: an address that bounced is not a person who said no, '
  'but mailing it again damages the domain that also carries booking '
  'confirmations and voucher codes.';

ALTER TABLE email_campaigns  DISABLE ROW LEVEL SECURITY;
ALTER TABLE email_recipients DISABLE ROW LEVEL SECURITY;
ALTER TABLE email_optouts    DISABLE ROW LEVEL SECURITY;

-- Proof.
SELECT
  (SELECT count(*) FROM email_campaigns)  AS campaigns,
  (SELECT count(*) FROM email_recipients) AS recipients,
  (SELECT count(*) FROM email_optouts)    AS optouts;
