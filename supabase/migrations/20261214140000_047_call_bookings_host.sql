-- Calls are now taken by more than one person (Pedro for Spanish and English, João for Portuguese).
-- Each booking records whose calendar it is in, and the no-double-booking rule applies per person.
alter table public.call_bookings add column if not exists host text not null default 'pedro';
create unique index if not exists call_bookings_host_slot_uq on public.call_bookings (host, starts_at) where status = 'confirmed';
drop index if exists public.call_bookings_slot_uq;
