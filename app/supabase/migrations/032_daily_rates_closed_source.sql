-- 032_daily_rates_closed_source.sql
-- Tag WHO closed a date so the Booking.com iCal sync can manage its own blocks
-- without ever touching dates the owner closed manually in the rate calendar.
--   NULL / 'manual'  = closed by the owner (rate calendar) — never auto-reopened
--   'booking_com'    = auto-mirrored from the Booking.com iCal feed (block-only;
--                      reopened automatically when it drops out of the feed)
ALTER TABLE daily_rates ADD COLUMN IF NOT EXISTS closed_source TEXT;
