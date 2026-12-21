-- 081 · Notifications on staff phones (Web Push)
--
-- Every event the hotel inbox hears about — a new booking from any channel, a
-- guest asking for cleaning or towels, a guest saying they have left, a
-- check-in form filled in — now also lands on the phones of the staff who
-- asked for it, as a notification on the lock screen. The SANN icon on the
-- home screen is the app; no app store involved.
--
-- push_subscriptions — one row per phone/browser that said yes. A row belongs
-- either to a staff login (admin) or to a housekeeper (PIN), never both.
-- `topics` is what that device wants to hear about; the setup screen writes it.
-- A subscription the push service reports gone (404/410) is deleted by the
-- sender, so the table keeps itself clean.
--
-- push_keys — the server's own VAPID key pair, made on first use by
-- lib/push.ts so nobody has to generate keys or set env vars. One row.
--
-- Both: RLS on with NO policy. Only the service-role client (the API routes)
-- can read or write them — a private key and a list of endpoints are nobody
-- else's business.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint       TEXT NOT NULL UNIQUE,
  p256dh         TEXT NOT NULL,
  auth           TEXT NOT NULL,
  staff_id       UUID,
  housekeeper_id UUID,
  label          TEXT,
  topics         TEXT[] NOT NULL DEFAULT ARRAY['booking','checkin','cleaning','checkout','urgent'],
  user_agent     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS push_subscriptions_staff_idx ON push_subscriptions (staff_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_hk_idx ON push_subscriptions (housekeeper_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS push_keys (
  id          INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_key  TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE push_keys ENABLE ROW LEVEL SECURITY;
