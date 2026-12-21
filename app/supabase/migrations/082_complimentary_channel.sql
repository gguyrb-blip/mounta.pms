-- 082 — Complimentary is a channel (2026-10)
-- Run in: Supabase Dashboard → SQL Editor
--
-- 081 made a giveaway a flag with a reason and a value, which asked staff for
-- three things to record one fact. It is a CHANNEL instead: "where did this
-- stay come from" already has a field, it is on every screen that lists a
-- booking, and unlike the stay status it is not a lifecycle — checking in
-- cannot overwrite it the way it would overwrite a status.
--
-- booking_source is an enum, so the value has to exist before the app can
-- write it.
--
-- The flag from 081 stays: it is what records comp_value, and the booking page
-- now derives it from the channel so the two cannot disagree. comp_reason is
-- no longer written — the reason belongs in internal_notes, where staff can
-- say what actually happened.

alter type booking_source add value if not exists 'complimentary';

-- ─────────────────────────────────────────────────────────────────────────
-- STOP. Run everything above FIRST, on its own.
--
-- Postgres will not let a new enum value be used in the same transaction that
-- added it ("unsafe use of new value of enum type"), and the SQL Editor runs a
-- script as one transaction. Run the block below as a SECOND, separate run.
-- ─────────────────────────────────────────────────────────────────────────

-- SANN00804 — the barter review stay, keyed as 'direct' because there was
-- nothing else to key it as. Moving it onto the channel matters: the booking
-- page now derives is_complimentary FROM the channel, so the first time anyone
-- opens this booking and presses Save, a row still marked 'direct' would have
-- its flag cleared and quietly rejoin the ADR denominator.
update public.bookings
set booking_source   = 'complimentary',
    is_complimentary = true
where booking_ref = 'SANN00804';
