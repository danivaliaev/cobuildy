-- A link a staff member sends to a lead (WhatsApp, email): it opens a page with the lead's saved project and leads to registration.
-- The token is shown once at creation and stored only as a hash. It expires after 14 days and can be used by anyone holding the link
-- (it only restores the visitor's own funnel session in their browser; signing in still proves the email).
create table if not exists public.funnel_links (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.funnel_sessions(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '14 days'),
  revoked_at timestamptz,
  opens int not null default 0,
  first_opened_at timestamptz
);
create index if not exists funnel_links_session_idx on public.funnel_links (session_id);
alter table public.funnel_links enable row level security;
revoke all on public.funnel_links from anon, authenticated;

create or replace function public.admin_create_funnel_link(p_session uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  if not exists (select 1 from public.funnel_sessions where id = p_session) then raise exception 'lead not found'; end if;
  insert into public.funnel_links (session_id, token_hash, created_by)
  values (p_session, encode(sha256(convert_to(t, 'utf8')), 'hex'), auth.uid());
  return t;
end $$;
revoke execute on function public.admin_create_funnel_link(uuid) from public, anon;
grant execute on function public.admin_create_funnel_link(uuid) to authenticated;

-- Public: what the /join page shows. No phone, no email, first name only.
create or replace function public.funnel_link_open(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.funnel_links; s public.funnel_sessions;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into l from public.funnel_links where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if not found or l.revoked_at is not null or l.expires_at < now() then return null; end if;
  update public.funnel_links set opens = opens + 1, first_opened_at = coalesce(first_opened_at, now()) where id = l.id;
  select * into s from public.funnel_sessions where id = l.session_id;
  if not found then return null; end if;
  return jsonb_build_object('sid', s.id, 'first_name', split_part(coalesce(s.name, ''), ' ', 1), 'lang', coalesce(s.source->>'lang', 'en'), 'score', s.score,
    'answers', jsonb_build_object('strategy', s.answers->'strategy', 'geo', s.answers->'geo', 'city', s.answers->'city', 'stage', s.answers->'stage',
      'gdv', s.answers->'gdv', 'ask', s.answers->'ask', 'equity', s.answers->'equity', 'permit', s.answers->'permit'));
end $$;
revoke execute on function public.funnel_link_open(text) from public;
grant execute on function public.funnel_link_open(text) to anon, authenticated;

create or replace function public.admin_funnel_links(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('created_at', created_at, 'expires_at', expires_at, 'opens', opens, 'first_opened_at', first_opened_at, 'revoked', revoked_at is not null) order by created_at desc)
    from public.funnel_links where session_id = p_session), '[]'::jsonb);
end $$;
revoke execute on function public.admin_funnel_links(uuid) from public, anon;
grant execute on function public.admin_funnel_links(uuid) to authenticated;
