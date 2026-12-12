-- /meta-test: an AI assessment shown to the visitor after the questions, and a call with Pedro booked on the same screen.
-- Additive only: two columns on funnel_sessions, one config table, one bookings table. Nothing existing changes.

alter table public.funnel_sessions add column if not exists feedback jsonb;
alter table public.funnel_sessions add column if not exists feedback_at timestamptz;

-- Rules for the slots, one row, editable by staff in SQL for now.
create table if not exists public.booking_config (
  id int primary key default 1 check (id = 1),
  tz text not null default 'Europe/Madrid',
  weekdays int[] not null default '{1,2,3,4,5}',          -- 1 = Monday ... 7 = Sunday
  day_start text not null default '10:00',
  day_end text not null default '18:00',
  duration_min int not null default 20 check (duration_min between 10 and 90),
  buffer_min int not null default 10 check (buffer_min between 0 and 60),
  min_notice_hours int not null default 3,
  horizon_days int not null default 7 check (horizon_days between 1 and 30),
  max_per_day int not null default 6,
  qualified_only boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.booking_config (id) values (1) on conflict do nothing;

create table if not exists public.call_bookings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.funnel_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  email text not null check (char_length(email) between 5 and 200),
  name text,
  phone text,
  lang text,
  visitor_tz text,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  cancel_token uuid not null default gen_random_uuid(),
  gcal_event_id text,
  meet_url text,
  synced boolean not null default false,                  -- false while Google Calendar is not connected
  cancelled_at timestamptz
);
create unique index if not exists call_bookings_slot_uq on public.call_bookings (starts_at) where status = 'confirmed';
create unique index if not exists call_bookings_session_uq on public.call_bookings (session_id) where status = 'confirmed';
create index if not exists call_bookings_starts_idx on public.call_bookings (starts_at);
alter table public.booking_config enable row level security;
alter table public.call_bookings enable row level security;
revoke all on public.booking_config, public.call_bookings from anon, authenticated;

-- Staff see the bookings with what the visitor answered, so Pedro can prepare.
create or replace function public.admin_call_bookings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'starts_at', b.starts_at, 'status', b.status, 'email', b.email, 'name', b.name, 'phone', b.phone, 'meet_url', b.meet_url, 'synced', b.synced,
      'session_id', b.session_id, 'score', s.score, 'answers', s.answers, 'feedback', s.feedback, 'created_at', b.created_at) order by b.starts_at desc)
    from public.call_bookings b join public.funnel_sessions s on s.id = b.session_id), '[]'::jsonb);
end $$;
revoke execute on function public.admin_call_bookings() from public, anon;
grant execute on function public.admin_call_bookings() to authenticated;
