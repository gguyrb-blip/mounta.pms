-- 016 — Add 'pending' to booking_status (for web bookings awaiting owner confirmation)
-- Run this in: Supabase Dashboard → SQL Editor

ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'pending';

-- Note: bookings created via the public website endpoint use status='pending'.
-- Owner reviews them in /admin/bookings and confirms (→ 'confirmed') or cancels.
