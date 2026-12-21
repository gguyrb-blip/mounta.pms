-- 038 — Fix Supabase Security Advisor errors (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- All three are safe: the housekeeper tables are only ever touched by server-side
-- API routes using the service_role key (which bypasses RLS), and the view is
-- unused by the app. Enabling RLS blocks the public anon key from these tables;
-- security_invoker makes the view respect the caller's RLS.

-- 1) Housekeeper PIN tables — enable RLS (only service_role reaches them → app unaffected)
ALTER TABLE public.housekeepers               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.housekeeper_login_attempts ENABLE ROW LEVEL SECURITY;

-- 2) booking_passport_status view — stop it running as SECURITY DEFINER; make it
--    respect the querying role's RLS on the underlying bookings / booking_guests.
ALTER VIEW public.booking_passport_status SET (security_invoker = true);
