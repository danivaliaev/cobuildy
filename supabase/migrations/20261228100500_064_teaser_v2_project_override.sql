-- Teaser v2: a per-project switch next to the per-company one (applied to the live project via MCP on 2026-12-28).
create table if not exists public.teaser_v2_projects (
  project_id uuid primary key references public.projects(id) on delete cascade,
  enabled boolean not null default false,
  note text,
  updated_at timestamptz not null default now()
);
alter table public.teaser_v2_projects enable row level security;
create policy teaser_v2_projects_read on public.teaser_v2_projects for select using ((select public.is_staff()));

-- The new format is on for a project when the master switch is on and either the project or its company is switched on.
create or replace function public.teaser_v2_enabled_for(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.platform_flags where key = 'teaser_v2'), false)
     and (coalesce((select enabled from public.teaser_v2_projects where project_id = p_project), false)
          or coalesce((select r.enabled from public.projects p join public.teaser_v2_rollout r on r.company_id = p.company_id where p.id = p_project), false));
$$;
revoke all on function public.teaser_v2_enabled_for(uuid) from public, anon;
grant execute on function public.teaser_v2_enabled_for(uuid) to authenticated;

create or replace function public.set_teaser_v2_project(p_project uuid, p_enabled boolean, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  if not exists (select 1 from public.projects where id = p_project) then raise exception 'project not found'; end if;
  insert into public.teaser_v2_projects (project_id, enabled, note, updated_at) values (p_project, p_enabled, p_note, now())
  on conflict (project_id) do update set enabled = excluded.enabled, note = coalesce(excluded.note, public.teaser_v2_projects.note), updated_at = now();
  insert into public.audit_log (actor_id, action, table_name, row_id, data)
  values (auth.uid(), 'teaser_v2_project', 'projects', p_project::text, jsonb_build_object('enabled', p_enabled));
end $$;

create or replace function public.admin_teaser_v2_projects()
returns table(project_id uuid, code text, title text, status text, company_name text, enabled boolean)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return query
  select p.id, p.code, p.title, p.status::text, c.name, coalesce(o.enabled, false)
    from public.projects p left join public.companies c on c.id = p.company_id left join public.teaser_v2_projects o on o.project_id = p.id
   where p.status in ('draft', 'teaser_review')
   order by coalesce(o.enabled, false) desc, p.code;
end $$;
revoke all on function public.set_teaser_v2_project(uuid, boolean, text) from public, anon;
revoke all on function public.admin_teaser_v2_projects() from public, anon;
grant execute on function public.set_teaser_v2_project(uuid, boolean, text) to authenticated;
grant execute on function public.admin_teaser_v2_projects() to authenticated;

-- The developer functions now ask about the project, not only the company.
create or replace function public.save_teaser_v2(p_project uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.projects%rowtype;
begin
  select * into r from public.projects where id = p_project and owner_id = auth.uid() for update;
  if not found then raise exception 'project not found'; end if;
  if r.status not in ('draft','teaser_review') then raise exception 'the teaser can no longer be edited'; end if;
  if not public.teaser_v2_enabled_for(p_project) then raise exception 'the new teaser format is not enabled for this project'; end if;
  if jsonb_typeof(p_fields) <> 'object' then raise exception 'invalid fields'; end if;
  update public.projects set teaser_v2 = jsonb_build_object('schema', 2, 'fields', p_fields), v2_migrated_at = coalesce(v2_migrated_at, now()),
         v2_confirmed_at = case when status = 'teaser_review' then null else v2_confirmed_at end
   where id = p_project;
  perform public.v2_flat_sync(p_project, p_fields);
end $$;

create or replace function public.confirm_teaser_v2(p_project uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.projects%rowtype; f jsonb; k text; miss text[] := '{}';
begin
  select * into r from public.projects where id = p_project and owner_id = auth.uid() for update;
  if not found then raise exception 'project not found'; end if;
  if r.status <> 'teaser_review' or not r.needs_v2 then raise exception 'nothing to confirm'; end if;
  if not public.teaser_v2_enabled_for(p_project) then raise exception 'the new teaser format is not enabled for this project'; end if;
  f := r.teaser_v2->'fields';
  foreach k in array array['deal.country', 'deal.instrument', 'deal.asset_type', 'loc.region', 'loc.zone', 'ask.amount_eur', 'ask.term_months', 'ask.start_month', 'ask.use_of_funds', 'ask.repayment_source', 'asset.stage', 'permit.status', 'permit.type', 'permit.month', 'land.ownership', 'land.acquired', 'asset.encumbrances', 'val.as_is_eur', 'val.type', 'val.date', 'econ.gdv_eur', 'econ.gdv_basis', 'econ.total_cost_eur', 'capital_stack', 'sec.sponsor_first_loss_eur', 'milestones', 'sponsor.type', 'sponsor.borrower_is_spv', 'sponsor.projects_delivered'] loop
    if f is null or coalesce(f->k->>'st','empty') <> 'filled' then miss := miss || k; end if;
  end loop;
  if array_length(miss, 1) > 0 then raise exception 'required fields are missing: %', array_to_string(miss, ', '); end if;
  update public.projects set v2_confirmed_at = now() where id = p_project;
  insert into public.audit_log (actor_id, action, table_name, row_id) values (auth.uid(), 'teaser_v2_confirmed', 'projects', p_project::text);
end $$;

create or replace function public.submit_teaser_v2(p_project uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.projects%rowtype; f jsonb; k text; miss text[] := '{}';
begin
  select * into r from public.projects where id = p_project and owner_id = auth.uid() for update;
  if not found then raise exception 'project not found'; end if;
  if r.status <> 'draft' then raise exception 'project is not ready for a teaser review'; end if;
  if not public.teaser_v2_enabled_for(p_project) then raise exception 'the new teaser format is not enabled for this project'; end if;
  f := r.teaser_v2->'fields';
  foreach k in array array['deal.country', 'deal.instrument', 'deal.asset_type', 'loc.region', 'loc.zone', 'ask.amount_eur', 'ask.term_months', 'ask.start_month', 'ask.use_of_funds', 'ask.repayment_source', 'asset.stage', 'permit.status', 'permit.type', 'permit.month', 'land.ownership', 'land.acquired', 'asset.encumbrances', 'val.as_is_eur', 'val.type', 'val.date', 'econ.gdv_eur', 'econ.gdv_basis', 'econ.total_cost_eur', 'capital_stack', 'sec.sponsor_first_loss_eur', 'milestones', 'sponsor.type', 'sponsor.borrower_is_spv', 'sponsor.projects_delivered'] loop
    if f is null or coalesce(f->k->>'st','empty') <> 'filled' then miss := miss || k; end if;
  end loop;
  if array_length(miss, 1) > 0 then raise exception 'required fields are missing: %', array_to_string(miss, ', '); end if;
  update public.projects set status = 'teaser_review', v2_confirmed_at = now(), needs_v2 = false where id = p_project;
  insert into public.audit_log (actor_id, action, table_name, row_id) values (auth.uid(), 'teaser_submitted', 'projects', p_project::text);
end $$;

