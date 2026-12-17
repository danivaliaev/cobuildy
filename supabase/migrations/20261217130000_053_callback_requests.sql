-- "Call me" requests from the booking funnels: one per funnel session.
create table if not exists public.callback_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.funnel_sessions(id) on delete cascade,
  name text not null,
  phone text not null,
  email text not null,
  lang text not null,
  host text,
  status text not null default 'new' check (status in ('new','called','closed')),
  created_at timestamptz not null default now()
);
alter table public.callback_requests enable row level security; -- no policies: written by the funnel-call edge function (service role), read by staff through admin tools
