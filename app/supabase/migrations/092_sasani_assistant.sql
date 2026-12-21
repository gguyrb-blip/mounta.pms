-- 092 — Sasani, the booking assistant on /stay (2026-11)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Sasani is the key-cat that chats with guests on app.sannstay.com/stay: she
-- checks free beds and rooms, quotes the exact price, and books — through the
-- same path a website booking takes (a 30-minute hold and a Beam pay link).
--
-- Everything she needs is per property, so it lives on `properties` rather than
-- in a table of its own:
--
--   sasani_enabled      the switch in Admin → Settings. OFF until someone turns
--                       it on: a chat that takes bookings is not something to
--                       appear on a guest's screen by surprise.
--   sasani_daily_limit  messages per day before she politely steps aside. The
--                       page is public; this is the ceiling on what a bored
--                       stranger, or a script, can spend.
--   sasani_usage_day /  today's count, in Bangkok time, reset by the first
--   sasani_usage_count  message of a new day (see sasani_bump below).
--   sasani_notes        what she may tell guests about the place, in the
--                       owner's words — rules, facilities, how to get there.
--                       Edited in Admin, not in code: a fact that changes
--                       should not need a deploy, and she must never state a
--                       fact that is not written down somewhere staff can see.

alter table public.properties
  add column if not exists sasani_enabled boolean not null default false;
alter table public.properties
  add column if not exists sasani_daily_limit integer not null default 300
    check (sasani_daily_limit between 0 and 5000);
alter table public.properties
  add column if not exists sasani_usage_day date;
alter table public.properties
  add column if not exists sasani_usage_count integer not null default 0;
alter table public.properties
  add column if not exists sasani_notes text;

-- One message counted, atomically, and today's total returned. Two guests
-- typing at the same moment must not both read 299 and both be let through.
create or replace function public.sasani_bump(p_property uuid)
returns integer
language sql
as $$
  update public.properties set
    sasani_usage_count = case
      when sasani_usage_day = (now() at time zone 'Asia/Bangkok')::date
        then sasani_usage_count + 1
      else 1
    end,
    sasani_usage_day = (now() at time zone 'Asia/Bangkok')::date
  where id = p_property
  returning sasani_usage_count;
$$;

-- Called only by the server (service role). Not by a browser.
revoke all on function public.sasani_bump(uuid) from public, anon, authenticated;

-- What she knows about Thungsao on day one — taken from the page the owner
-- approved. Only written where nothing is there yet, so running this twice
-- never overwrites an edit made in Admin.
update public.properties
set sasani_notes = $notes$
- Near the Hat Yai bus terminal and the ASEAN Night Bazaar.
- 10-bed dormitory for MEN ONLY, sold per bed. Every bed has a curtain, a reading light, a power socket and a locker. Air-conditioning runs 15:00–11:00. We give a lower bunk first whenever one is free that night.
- Private rooms have their own bathroom: the Double Room sleeps 2, the Family Room suits a family or a small group of about 4.
- Women and mixed groups: offer a private room, never the dorm.
- Self check-in: the door code and key-box details are sent before arrival; arrive any time from check-in time.
- Online pre check-in with a passport, or a Thai ID card for Thai guests (required for TM.30).
- Parking for 2 cars and 10 motorbikes.
- Free cancellation until 7 days before arrival; within 7 days, or a no-show, the full price is charged.
- Early check-in / late check-out on request, subject to availability.
- Human help: LINE @245qdfzu or WhatsApp +66 65 634 6834.
$notes$
where slug = 'thungsao' and sasani_notes is null;
