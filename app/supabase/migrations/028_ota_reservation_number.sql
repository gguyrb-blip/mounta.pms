-- 028 — OTA reservation number
-- The OTA's own confirmation/reservation code (e.g. Airbnb "HMABC123",
-- Booking.com "1234567890"), separate from our internal booking_ref. Used to
-- cross-reference with OTA payouts and guest lookups.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS ota_reservation_number TEXT;
