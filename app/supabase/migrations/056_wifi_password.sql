-- 056 — Wi-Fi password alongside the network name (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- The /stay landing showed a hardcoded "sann_guest" chip and no password at
-- all, so a guest still had to ask. Both now live on the property and are
-- editable in Admin → Settings, like the lockbox code.

alter table public.properties
  add column if not exists wifi_password text;

update public.properties set
  wifi_name     = 'Sann_thungsao_2.4G',
  wifi_password = 'Sannhatyai'
where slug = 'thungsao';
