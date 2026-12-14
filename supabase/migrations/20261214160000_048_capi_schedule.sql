-- Server-side twin of the Schedule event (a call booked on /meta-test): sent once per session.
alter table public.funnel_sessions add column if not exists capi_schedule_at timestamptz;
