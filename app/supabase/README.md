# Database

`migrations/20261221000000_mounta_base.sql` builds the whole schema for a new
hotel's Supabase project: tables, functions, triggers, indexes, RLS and the
storage buckets. It holds no data.

## New hotel

1. Create the Supabase project (Singapore region).
2. SQL Editor → paste the base migration → Run. Or, with the Supabase CLI
   linked to the project: `supabase db push`.
3. Create the first staff login in Authentication → Users, then insert the
   matching row in `staff` (role `owner`).
4. Add the property, rooms and beds from the admin (Settings / Rooms).

## Rules

- Every table has row level security on and no policy for `anon` or
  `authenticated`. The app reads and writes only from the server with the
  service-role key. Never put the service-role key in a `NEXT_PUBLIC_` variable.
- A new table must `enable row level security` in its own migration.
- New migrations go next to the base one, named `YYYYMMDDHHMMSS_what.sql`.
