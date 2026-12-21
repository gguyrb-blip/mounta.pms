-- 036_booking_payments.sql
-- Let a cashflow entry (cash_entries) be tied to a booking and carry a payment
-- slip, so recording a Direct deposit/payment on a booking also creates a
-- cashflow transaction with the slip attached.
alter table cash_entries add column if not exists booking_id uuid references bookings(id) on delete set null;
alter table cash_entries add column if not exists slip_url text;
create index if not exists cash_entries_booking_id_idx on cash_entries(booking_id);
