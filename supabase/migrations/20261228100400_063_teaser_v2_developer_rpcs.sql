-- Teaser v2: save / confirm / submit RPCs for developers (applied to the live project via MCP on 2026-12-28).
-- Nothing here is reachable until the company is switched on in teaser_v2_rollout and the master flag is on.

create or replace function public.v2_flat_sync(p_project uuid, p_f jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  num numeric; ask numeric; cost numeric; gdv numeric; ins text; lic text; atype text; ctry text; inst text[];
begin
  ask  := nullif(p_f->'ask.amount_eur'->>'n','')::numeric;
  cost := nullif(p_f->'econ.total_cost_eur'->>'n','')::numeric;
  gdv  := nullif(p_f->'econ.gdv_eur'->>'n','')::numeric;
  ins  := p_f->'deal.instrument'->>'v';
  lic  := p_f->'permit.status'->>'v';
  atype:= p_f->'deal.asset_type'->>'v';
  ctry := p_f->'deal.country'->>'v';
  if ins is not null then
    inst := case ins when 'mezzanine' then array['mezz'] when 'preferred_equity' then array['equity'] when 'equity' then array['equity'] else array['senior'] end;
  end if;
  update public.projects set
    ask_eur = coalesce(ask, ask_eur),
    cost_eur = coalesce(cost, cost_eur),
    gdv_eur = coalesce(gdv, gdv_eur),
    ltc = case when ask is not null and cost is not null and cost > 0 then round(ask / cost, 4) else ltc end,
    margin = case when gdv is not null and cost is not null and cost > 0 then round((gdv - cost) / cost, 4) else margin end,
    term_months = coalesce(nullif(p_f->'ask.term_months'->>'n','')::int, term_months),
    units = coalesce(nullif(p_f->'asset.units_total'->>'n','')::int, units),
    instrument = coalesce(inst, instrument),
    license = case lic when 'granted' then 'granted' when 'not_required' then 'granted' when 'filed' then 'submitted' when 'not_filed' then 'none' else license end,
    asset = case when atype in ('residential_building','villa','subdivision','mixed') then 'RES' else asset end,
    geo = case when geo is null and ctry = 'ES' then 'XES' when geo is null and ctry = 'PT' then 'XPT' else geo end
  where id = p_project;
end $$;
revoke all on function public.v2_flat_sync(uuid, jsonb) from public, anon, authenticated;

create or replace function public.save_teaser_v2(p_project uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.projects%rowtype;
begin
  select * into r from public.projects where id = p_project and owner_id = auth.uid() for update;
  if not found then raise exception 'project not found'; end if;
  if r.status not in ('draft','teaser_review') then raise exception 'the teaser can no longer be edited'; end if;
  if not public.teaser_v2_enabled(r.company_id) then raise exception 'the new teaser format is not enabled for this company'; end if;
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
  if not public.teaser_v2_enabled(r.company_id) then raise exception 'the new teaser format is not enabled for this company'; end if;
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
  if not public.teaser_v2_enabled(r.company_id) then raise exception 'the new teaser format is not enabled for this company'; end if;
  f := r.teaser_v2->'fields';
  foreach k in array array['deal.country', 'deal.instrument', 'deal.asset_type', 'loc.region', 'loc.zone', 'ask.amount_eur', 'ask.term_months', 'ask.start_month', 'ask.use_of_funds', 'ask.repayment_source', 'asset.stage', 'permit.status', 'permit.type', 'permit.month', 'land.ownership', 'land.acquired', 'asset.encumbrances', 'val.as_is_eur', 'val.type', 'val.date', 'econ.gdv_eur', 'econ.gdv_basis', 'econ.total_cost_eur', 'capital_stack', 'sec.sponsor_first_loss_eur', 'milestones', 'sponsor.type', 'sponsor.borrower_is_spv', 'sponsor.projects_delivered'] loop
    if f is null or coalesce(f->k->>'st','empty') <> 'filled' then miss := miss || k; end if;
  end loop;
  if array_length(miss, 1) > 0 then raise exception 'required fields are missing: %', array_to_string(miss, ', '); end if;
  update public.projects set status = 'teaser_review', v2_confirmed_at = now(), needs_v2 = false where id = p_project;
  insert into public.audit_log (actor_id, action, table_name, row_id) values (auth.uid(), 'teaser_submitted', 'projects', p_project::text);
end $$;

revoke all on function public.save_teaser_v2(uuid, jsonb) from public, anon;
revoke all on function public.confirm_teaser_v2(uuid) from public, anon;
revoke all on function public.submit_teaser_v2(uuid) from public, anon;
grant execute on function public.save_teaser_v2(uuid, jsonb) to authenticated;
grant execute on function public.confirm_teaser_v2(uuid) to authenticated;
grant execute on function public.submit_teaser_v2(uuid) to authenticated;
