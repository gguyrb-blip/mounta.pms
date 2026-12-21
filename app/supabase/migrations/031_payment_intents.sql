-- 031_payment_intents.sql
-- Payment step for self check-in / walk-in (KBank QR auto-confirm, PromptPay fallback).
-- Each row = one QR payment attempt. On success we mark the booking paid (cash-basis).

CREATE TABLE IF NOT EXISTS payment_intents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID REFERENCES bookings(id) ON DELETE SET NULL,
  property_id     UUID,
  provider        TEXT NOT NULL DEFAULT 'promptpay',   -- kbank | promptpay | manual
  purpose         TEXT,                                 -- checkin | walkin | balance
  partner_txn_ref TEXT UNIQUE NOT NULL,                 -- our reference sent to the bank
  amount          NUMERIC(12,2) NOT NULL,
  currency        TEXT NOT NULL DEFAULT 'THB',
  status          TEXT NOT NULL DEFAULT 'pending',      -- pending | paid | expired | failed | canceled
  qr_payload      TEXT,                                 -- EMVCo string to render as QR
  qr_image_url    TEXT,                                 -- optional, if provider returns an image
  kbank_qr_id     TEXT,                                 -- KBank's QR / partner reference
  kbank_txn_no    TEXT,                                 -- bank transaction id on success
  paid_amount     NUMERIC(12,2),
  paid_at         TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ,
  raw_response    JSONB,                                -- last provider payload (audit)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_booking ON payment_intents(booking_id);
CREATE INDEX IF NOT EXISTS idx_payment_intents_status  ON payment_intents(status);
CREATE INDEX IF NOT EXISTS idx_payment_intents_ref     ON payment_intents(partner_txn_ref);
