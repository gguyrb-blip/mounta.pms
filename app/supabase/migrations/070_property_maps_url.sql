-- 070 · Where the property actually is, as a link a guest can tap.
--
-- The pre-arrival email tells a guest to come tomorrow; an address in text is
-- something they then have to retype into a maps app while holding luggage.
-- The link belongs to the property rather than the email template because the
-- two buildings are 30 km apart and sending a Hat Yai guest to Thung Sao is the
-- one mistake this email could make that a guest cannot recover from.
--
-- Nullable on purpose: a property with no link simply omits the map block.

alter table public.properties add column if not exists maps_url text;

comment on column public.properties.maps_url is
  'Public Google Maps link for guests. Shown in the pre-arrival email; omitted when null.';

update public.properties
   set maps_url = 'https://maps.app.goo.gl/kWWXxpaFkNqEHKHM7'
 where slug = 'thungsao' and maps_url is null;
