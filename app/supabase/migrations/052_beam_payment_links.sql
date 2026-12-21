-- 052 — Beam Checkout payment links (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- One row per payment attempt: which bookings it covers, the hosted checkout URL
-- we sent the guest to, Beam's id for it, and how it ended. The webhook and the
-- return-page poll both settle through this row, which is what makes a duplicate
-- delivery harmless.
--
-- Self-contained on purpose: migration 031 introduced payment_intents for the
-- KBank-QR design that was never adopted, and it was never run — so this creates
-- the table if it is missing and only adds the new columns if it is not.

create table if not exists public.payment_intents (
  id              uuid primary key default gen_random_uuid(),
  booking_id      uuid references public.bookings(id) on delete set null,
  property_id     uuid,
  provider        text not null default 'beam',      -- beam | promptpay | manual
  purpose         text,                              -- booking | checkin | walkin | balance
  partner_txn_ref text unique not null,              -- our referenceId, echoed back by the webhook
  amount          numeric(12,2) not null,
  currency        text not null default 'THB',
  status          text not null default 'pending',   -- pending | paid | expired | failed | canceled
  qr_payload      text,
  qr_image_url    text,
  kbank_qr_id     text,
  kbank_txn_no    text,
  paid_amount     numeric(12,2),
  paid_at         timestamptz,
  expires_at      timestamptz,
  raw_response    jsonb,
  created_at      timestamptz not null default now()
);

-- New for Beam (no-ops when the table was just created with them absent).
alter table public.payment_intents add column if not exists checkout_url text;
alter table public.payment_intents add column if not exists provider_ref  text;   -- Beam paymentLinkId / chargeId
alter table public.payment_intents add column if not exists booking_ids   uuid[] not null default '{}';

create index if not exists idx_payment_intents_booking      on public.payment_intents(booking_id);
create index if not exists idx_payment_intents_status       on public.payment_intents(status);
create index if not exists idx_payment_intents_ref          on public.payment_intents(partner_txn_ref);
-- Webhooks arrive keyed by Beam's id, and they arrive more than once.
create index if not exists idx_payment_intents_provider_ref on public.payment_intents(provider_ref);

-- Server-side only (service_role): an intent carries what a guest owes.
alter table public.payment_intents enable row level security;
drop policy if exists "service_role full access on payment_intents" on public.payment_intents;
create policy "service_role full access on payment_intents"
  on public.payment_intents for all to service_role
  using (true) with check (true);
