-- approve_teaser: block while teaser v2 is missing for needs_v2 projects, and freeze an immutable snapshot on approval.
create or replace function public.approve_teaser(p_project uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r public.projects%rowtype; v int; c jsonb; sv smallint;
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  select * into r from public.projects where id = p_project and status = 'teaser_review' for update;
  if not found then raise exception 'no teaser waiting for review'; end if;
  if r.needs_v2 and (r.teaser_v2 is null or r.v2_confirmed_at is null) then
    raise exception 'the developer must complete the teaser in the new format first';
  end if;
  if r.teaser_v2 is not null and r.v2_confirmed_at is not null then
    sv := 2; c := r.teaser_v2;
  else
    sv := 1;
    c := jsonb_build_object('geo',r.geo,'city',r.city,'asset',r.asset,'instrument',r.instrument,'ask_eur',r.ask_eur,'cost_eur',r.cost_eur,
         'gdv_eur',r.gdv_eur,'ltc',r.ltc,'margin',r.margin,'license',r.license,'presales',r.presales,'units',r.units,
         'build_months',r.build_months,'term_months',r.term_months,'expected_return',r.expected_return,'strategy',r.strategy,'fields',r.profile->'fields');
  end if;
  select coalesce(max(version),0)+1 into v from public.teaser_versions where project_id = p_project;
  insert into public.teaser_versions(project_id, version, schema_version, content, content_hash, approved_by)
    values (p_project, v, sv, c, md5(c::text), auth.uid());
  update public.projects set status='approved', teaser_approved_by=auth.uid(), teaser_approved_at=now(), teaser_schema=sv, needs_v2=false
   where id = p_project;
  insert into public.audit_log (actor_id, action, table_name, row_id, data)
    values (auth.uid(), 'teaser_approved', 'projects', p_project::text, jsonb_build_object('version', v, 'schema', sv));
end $$;
