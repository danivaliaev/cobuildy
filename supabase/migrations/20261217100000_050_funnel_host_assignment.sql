-- Spanish /meta funnel: the manager (Pedro or Gonzalo) is chosen when the lead reaches the booking card, alternating so each gets every other lead.
alter table public.funnel_sessions add column if not exists host text;
alter table public.funnel_sessions add column if not exists host_assigned_at timestamptz;

-- Returns the lead's manager. A lead keeps the manager he was given; a new lead gets the manager who was assigned longest ago (never assigned counts as longest).
create or replace function public.assign_funnel_host(p_session uuid, p_hosts text[])
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_host text;
begin
  if p_hosts is null or coalesce(array_length(p_hosts, 1), 0) = 0 then return null; end if;
  perform pg_advisory_xact_lock(hashtext('assign_funnel_host'));
  select host into v_host from public.funnel_sessions where id = p_session;
  if v_host is not null and v_host = any (p_hosts) then return v_host; end if;
  select h.host into v_host
  from unnest(p_hosts) with ordinality as h(host, pos)
  order by (select max(s.host_assigned_at) from public.funnel_sessions s where s.host = h.host) asc nulls first, h.pos
  limit 1;
  update public.funnel_sessions set host = v_host, host_assigned_at = now() where id = p_session;
  return v_host;
end $$;
revoke all on function public.assign_funnel_host(uuid, text[]) from public, anon, authenticated;
grant execute on function public.assign_funnel_host(uuid, text[]) to service_role;
