-- 082 · Chat between a staying guest and the desk
--
-- A guest writes from their stay pass (/stay/pass/<token>); staff answer from
-- /admin/chat. One thread per booking, open from the check-in day to the
-- check-out day while the stay has not ended (lib/guest-chat.ts decides).
--
-- chat_messages — every line of every thread.
--   sender: 'guest' (from the pass), 'staff' (from admin), 'auto' (the
--   out-of-hours reply). read_by_staff_at / read_by_guest_at drive the unread
--   badges on each side.
--
-- push_subscriptions.booking_id — a guest's phone that said yes to
-- notifications, so a staff reply reaches them with the pass closed. Such a
-- row has no staff_id and no housekeeper_id.
--
-- RLS on with NO policy, like 081: only the service-role API routes touch
-- these. A guest proves who they are with the pass token, checked server-side.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS chat_messages (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id       UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  property_id      UUID,
  sender           TEXT NOT NULL CHECK (sender IN ('guest', 'staff', 'auto')),
  staff_id         UUID,
  body             TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_by_staff_at TIMESTAMPTZ,
  read_by_guest_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS chat_messages_booking_idx ON chat_messages (booking_id, created_at);
CREATE INDEX IF NOT EXISTS chat_messages_recent_idx ON chat_messages (created_at DESC);
CREATE INDEX IF NOT EXISTS chat_messages_unread_staff_idx ON chat_messages (booking_id)
  WHERE sender = 'guest' AND read_by_staff_at IS NULL;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS booking_id UUID REFERENCES public.bookings(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS push_subscriptions_booking_idx ON push_subscriptions (booking_id);
