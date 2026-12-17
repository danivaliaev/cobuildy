-- Own weekly hours per host. A host without a row uses the shared booking_config hours.
-- windows: ISO weekday (1 = Monday ... 7 = Sunday) -> list of [start, end] in the booking_config time zone.
create table if not exists public.host_availability (
  host text primary key,
  windows jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.host_availability enable row level security; -- no policies: only the service role (edge functions) reads it

insert into public.host_availability (host, windows) values
  ('gonzalo', '{"1":[["10:00","13:30"],["15:30","16:30"]],"2":[["10:00","13:30"],["15:30","16:30"]],"3":[["10:00","13:30"],["15:30","16:30"]],"4":[["10:00","13:30"],["15:30","16:30"]],"5":[["10:00","13:30"]]}'::jsonb)
on conflict (host) do update set windows = excluded.windows, updated_at = now();
