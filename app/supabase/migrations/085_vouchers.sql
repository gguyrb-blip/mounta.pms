-- 085 — Vouchers: a night sold now, slept in later (11.11 Super Sale)
-- Run in: Supabase Dashboard → SQL Editor. Safe to run as one block.
--
-- WHAT THIS IS
--
-- A voucher is one bed for one night, bought before anyone knows which night.
-- ฿299 instead of ฿350, usable on a Monday to Thursday, up to 31 March 2027.
-- The guest pays today and names the date whenever they like, which is the
-- whole point of the promotion and also the whole difficulty of it.
--
-- WHY IT IS NOT A BOOKING
--
-- A booking has dates. This does not, and giving it placeholder ones would put
-- it in the room board, the occupancy figures, the night audit and the
-- forecast, all of which would be describing a guest who is not coming on a
-- night nobody has agreed to. `open_date` bookings already exist for a
-- different problem — a real reservation whose dates are still being settled —
-- and counting them is a bug we have fixed once (see lib/sellable-units).
--
-- So a voucher is its own row until it is redeemed, and redeeming it creates a
-- normal booking with real dates that every other part of the system can read
-- without knowing vouchers exist.
--
-- THE MONEY IS NOT REVENUE YET
--
-- This is the part that matters most, and it is an accounting decision the
-- owner made, not a technical one: the cash arrives in November, the hostel
-- earns it on the night the guest sleeps here. Counting it on the day of sale
-- would flatter November and leave March with a serviced guest and no income
-- against the cost of servicing them.
--
-- The schema enforces it by shape rather than by anyone remembering:
--
--   * a voucher is NOT a booking, so no revenue report can see it — every one
--     of them reads `bookings`, and nothing in lib/insights will ever join here
--   * redeeming it CREATES the booking, so the revenue appears, dated to the
--     stay, through exactly the path every other stay already takes
--
-- `redeemed_at` and `booking_id` are therefore the moment of recognition, and
-- the unredeemed rows are the liability: money held for a service still owed.
-- `SELECT sum(price_paid) FROM vouchers WHERE status = 'active'` is that
-- number, and the admin screen shows it so it is never a surprise.
--
-- CODES
--
-- SV-XXXX-XXXX, from an alphabet with no O/0 or I/1/L: these get read off a
-- phone screen and typed by a tired person at a bus terminal. Generated in the
-- application, not here, so the alphabet lives in one place (lib/vouchers).

CREATE TABLE IF NOT EXISTS vouchers (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- What the guest reads out. Unique because it is the only thing identifying
  -- the voucher to its holder.
  code              TEXT NOT NULL UNIQUE,

  -- Which promotion. A second campaign should not need a second table, and
  -- "how did 11.11 do" is a question that outlives the campaign.
  campaign          TEXT NOT NULL DEFAULT '11.11',

  property_id       UUID NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  -- The room it buys a bed in. Nullable so a future campaign can sell "any
  -- room" without this column having to mean something it does not.
  room_id           UUID REFERENCES rooms(id) ON DELETE SET NULL,

  -- ── what it is worth ────────────────────────────────────────────────
  nights            INT  NOT NULL DEFAULT 1 CHECK (nights > 0),
  beds              INT  NOT NULL DEFAULT 1 CHECK (beds  > 0),
  -- The rate it stands in for, kept so "how much did we discount" survives a
  -- later change to the rack rate.
  face_value        NUMERIC(12,2) NOT NULL,
  price_paid        NUMERIC(12,2) NOT NULL CHECK (price_paid >= 0),

  -- ── who bought it ───────────────────────────────────────────────────
  -- Asked before paying, because the email is the only way the code reaches
  -- them and a typo found afterwards is a paid voucher nobody can use.
  buyer_name        TEXT NOT NULL,
  buyer_email       TEXT NOT NULL,
  buyer_phone       TEXT,

  -- ── the purchase ────────────────────────────────────────────────────
  -- Several vouchers bought together share one order_ref and one intent; it is
  -- also what Beam's webhook comes back carrying.
  order_ref         TEXT NOT NULL,
  payment_intent_id UUID REFERENCES payment_intents(id) ON DELETE SET NULL,

  -- pending → active → redeemed, or expired/cancelled on the way.
  --   pending   created, payment not confirmed. Never emailed, never usable.
  --   active    paid for. This is the liability.
  --   redeemed  turned into a booking; booking_id says which.
  --   expired   past expires_on without being used.
  --   cancelled refunded or written off by staff.
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','active','redeemed','expired','cancelled')),
  paid_at           TIMESTAMPTZ,

  -- ── when it may be used ─────────────────────────────────────────────
  -- A date, not a timestamp: "valid until 31 March" means the whole of the
  -- 31st, and a timestamp would quietly mean midnight at its start.
  expires_on        DATE NOT NULL,
  -- ISO day-of-week numbers the STAY may begin on: 1 = Monday … 7 = Sunday.
  -- Monday to Thursday for this campaign. An array rather than a flag so the
  -- rule is data — the next campaign may be weekends only, and that should be
  -- a different row, not a different deployment.
  stay_dows         SMALLINT[] NOT NULL DEFAULT '{1,2,3,4}',

  -- ── redemption ──────────────────────────────────────────────────────
  -- Together these two are the moment the money becomes revenue.
  redeemed_at       TIMESTAMPTZ,
  booking_id        UUID REFERENCES bookings(id) ON DELETE SET NULL,

  note              TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- A redeemed voucher without the booking it became is a row that claims a
  -- night was given away and cannot say to whom.
  CONSTRAINT voucher_redeemed_complete CHECK (
    status <> 'redeemed' OR (redeemed_at IS NOT NULL AND booking_id IS NOT NULL)
  ),
  -- Likewise: active means the money arrived.
  CONSTRAINT voucher_paid_when_active CHECK (
    status IN ('pending','cancelled') OR paid_at IS NOT NULL
  )
);

-- Written only through /api/public/voucher and the admin API, both of which
-- use the service role; nothing in the browser may read another person's
-- voucher, so RLS stays off and the API is the gate — the same arrangement
-- laundry_batches uses, for the same reason.
ALTER TABLE vouchers DISABLE ROW LEVEL SECURITY;

-- The redeem page's only question: "is this code real, and may it be used?"
CREATE INDEX IF NOT EXISTS idx_vouchers_code   ON vouchers(code);
-- The admin list, and the liability sum.
CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(campaign, status, created_at DESC);
-- "Which of mine are still unused?" — asked by email address when someone
-- writes in having lost the confirmation.
CREATE INDEX IF NOT EXISTS idx_vouchers_buyer  ON vouchers(lower(buyer_email));
-- The nightly sweep that expires what nobody used.
CREATE INDEX IF NOT EXISTS idx_vouchers_expiry ON vouchers(expires_on) WHERE status = 'active';
-- One voucher can only ever become one booking.
CREATE UNIQUE INDEX IF NOT EXISTS idx_vouchers_booking
  ON vouchers(booking_id) WHERE booking_id IS NOT NULL;

COMMENT ON TABLE vouchers IS
  'Pre-paid stay vouchers. Unredeemed rows are DEFERRED REVENUE: cash received '
  'for a night not yet provided. Revenue is recognised when the voucher is '
  'redeemed into a booking, never on the date of sale.';

-- Proof, one row.
SELECT
  (SELECT count(*) FROM information_schema.tables  WHERE table_name = 'vouchers') AS table_created,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'vouchers') AS columns,
  (SELECT count(*) FROM pg_indexes WHERE tablename = 'vouchers')                  AS indexes,
  (SELECT count(*) FROM vouchers)                                                 AS rows_now;
