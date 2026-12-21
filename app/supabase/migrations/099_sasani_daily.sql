-- 099 — Sasani's daily funnel: how many guests opened her chat, started a
-- check-in or a walk-in in it (and in the form, to compare), and finished.
--
-- Run in: Supabase Dashboard → SQL Editor. Safe to run twice.
--
-- WHY
--
-- After a week of Sasani being switched on, the only number there was is
-- today's message count on properties (092) — no history, and nothing about
-- check-ins at all. Asked "has anyone checked in with her?", the answer had to
-- be dug out of booking notes, and asked "where do they drop off?", there was
-- no answer. This is one counter per property, per Bangkok day, per event.
--
-- Counts, not rows per guest: no name, no booking, no IP — nothing here
-- identifies anyone. The events the page reports are de-duplicated per browser
-- tab before they are sent, so a refresh is not a second guest.
--
-- Events (lib/sasani-stats.ts is the list the code accepts):
--   chat_open            the guided chat opened on /stay
--   checkin_start_chat   a check-in started in the chat …
--   checkin_start_form   … or in the form
--   walkin_start_chat    a walk-in started in the chat …
--   walkin_start_form    … or in the form
--   checkin_done_chat    a check-in completed (server-side, /api/stay/pay) …
--   checkin_done_form
--   walkin_done_chat     a walk-in completed …
--   walkin_done_form
--   message_stay         a question sent to Sasani from /stay …
--   message_site         … or from the chat on sannstay.com
--
-- Scoped by property_id like everything else here; when tenancy (org_id)
-- arrives it comes through properties.

create table if not exists public.sasani_daily (
  property_id uuid not null references public.properties(id) on delete cascade,
  day         date not null,
  event       text not null,
  count       integer not null default 0,
  primary key (property_id, day, event)
);

-- Written and read only by the server (service role).
alter table public.sasani_daily enable row level security;

-- One event counted, atomically, on today's Bangkok date.
create or replace function public.sasani_count(p_property uuid, p_event text)
returns void
language sql
as $$
  insert into public.sasani_daily (property_id, day, event, count)
  values (p_property, (now() at time zone 'Asia/Bangkok')::date, p_event, 1)
  on conflict (property_id, day, event)
    do update set count = public.sasani_daily.count + 1;
$$;

-- Called only by the server (service role). Not by a browser.
revoke all on function public.sasani_count(uuid, text) from public, anon, authenticated;
