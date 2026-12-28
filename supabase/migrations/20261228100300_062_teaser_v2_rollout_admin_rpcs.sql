-- Admin RPCs for the teaser v2 switch (applied to the live project via MCP on 2026-12-28).
create or replace function public.admin_teaser_v2_rollout()
returns table(master boolean, company_id uuid, name text, enabled boolean, note text, projects bigint, in_review bigint)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return query
  select coalesce((select f.enabled from public.platform_flags f where f.key = 'teaser_v2'), false),
         c.id, c.name, coalesce(r.enabled, false), r.note,
         (select count(*) from public.projects p where p.company_id = c.id and p.status <> 'discarded'),
         (select count(*) from public.projects p where p.company_id = c.id and p.status = 'teaser_review')
    from public.companies c left join public.teaser_v2_rollout r on r.company_id = c.id
   order by c.created_at desc;
end $$;

create or replace function public.set_teaser_v2_rollout(p_company uuid, p_enabled boolean, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'company not found'; end if;
  insert into public.teaser_v2_rollout (company_id, enabled, note, updated_at) values (p_company, p_enabled, p_note, now())
  on conflict (company_id) do update set enabled = excluded.enabled, note = coalesce(excluded.note, public.teaser_v2_rollout.note), updated_at = now();
  insert into public.audit_log (actor_id, action, table_name, row_id, data)
  values (auth.uid(), 'teaser_v2_rollout', 'companies', p_company::text, jsonb_build_object('enabled', p_enabled));
end $$;

create or replace function public.set_teaser_v2_master(p_enabled boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  insert into public.platform_flags (key, enabled, updated_at) values ('teaser_v2', p_enabled, now())
  on conflict (key) do update set enabled = excluded.enabled, updated_at = now();
  insert into public.audit_log (actor_id, action, table_name, row_id, data)
  values (auth.uid(), 'teaser_v2_master', 'platform_flags', 'teaser_v2', jsonb_build_object('enabled', p_enabled));
end $$;

revoke all on function public.admin_teaser_v2_rollout() from public, anon;
revoke all on function public.set_teaser_v2_rollout(uuid, boolean, text) from public, anon;
revoke all on function public.set_teaser_v2_master(boolean) from public, anon;
grant execute on function public.admin_teaser_v2_rollout() to authenticated;
grant execute on function public.set_teaser_v2_rollout(uuid, boolean, text) to authenticated;
grant execute on function public.set_teaser_v2_master(boolean) to authenticated;
