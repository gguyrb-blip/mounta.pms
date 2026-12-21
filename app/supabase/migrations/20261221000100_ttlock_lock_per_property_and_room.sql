-- Which TTLock lock a guest's door code is issued on.
--
-- A room's own lock wins (a hostel with a smart lock on each room door);
-- otherwise the property's lock (one front door for the whole building).
-- The value is the lockId from the TTLock account; GET /api/admin/ttlock/status
-- lists every lock the account holds with its lockId.
alter table public.properties add column if not exists ttlock_lock_id bigint;
alter table public.rooms      add column if not exists ttlock_lock_id bigint;
