-- 033_booking_housekeeper.sql
-- Assign a housekeeper (free-text name) to each booking's check-out day, shown
-- in the Housekeeping page's check-out assignment table.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS housekeeper TEXT;
