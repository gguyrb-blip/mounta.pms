-- 049 — Multiple documents per expense AND per booking (2026-08)
-- Run in: Supabase Dashboard → SQL Editor
--
-- expenses.receipt_url held exactly one file, and revenue (bookings) had nowhere
-- to attach anything at all. One real transaction routinely has several: a
-- transfer slip, the vendor's receipt, and a tax invoice — all needed by the
-- accounting firm, all for the same row.
--
-- One table serves both sides. entity_id is a plain uuid rather than two
-- nullable FKs so a third kind of record can attach later without a schema
-- change; the app only ever queries by (entity_type, entity_id).
create table if not exists public.document_attachments (
  id          uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('expense','booking')),
  entity_id   uuid not null,
  path        text not null,          -- object path in the private 'receipts' bucket
  kind        text not null default 'other'
                check (kind in ('slip','receipt','tax_invoice','other')),
  note        text,
  created_at  timestamptz not null default now()
);

create index if not exists idx_doc_attach_entity
  on public.document_attachments(entity_type, entity_id);

-- Server-side only (service_role); block anon. Bills are private documents.
alter table public.document_attachments enable row level security;

-- Carry the existing single receipts over so nothing has to be re-uploaded.
-- Re-runnable: the NOT EXISTS guard keeps a second run from duplicating rows.
insert into public.document_attachments (entity_type, entity_id, path, kind)
select 'expense', e.id, e.receipt_url, 'receipt'
from public.expenses e
where e.receipt_url is not null
  and not exists (
    select 1 from public.document_attachments d
    where d.entity_type = 'expense' and d.entity_id = e.id and d.path = e.receipt_url
  );

-- expenses.receipt_url is intentionally left in place: it still feeds the
-- Google Sheet export and the 📎 button, and dropping a column that production
-- code reads is a separate, riskier change.
