-- 039 — Security Advisor warnings: pin function search_path (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- "Function Search Path Mutable" = the function inherits the caller's search_path,
-- which can be abused to shadow objects. Pinning it to `public` fixes the warning
-- and keeps the functions working (they reference tables in public).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'update_staff_updated_at', 'update_agents_updated_at',
        'next_booking_counter', 'mark_room_dirty_on_checkout'
      )
  loop
    execute format('alter function %s set search_path = public', f.sig);
  end loop;
end $$;
