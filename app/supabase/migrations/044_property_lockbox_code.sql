-- 044 — Property-level lockbox code (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- SANN Stay Hatyai's front-door lockbox code changes periodically for security.
-- Store it on the property so staff can update it anytime in Admin → Settings,
-- and the check-in form's house guide always shows the current code.
alter table public.properties
  add column if not exists lockbox_code text;
