-- Everything a reviewer needs before approving a teaser, in one call: the project, its documents, the developer,
-- the company, the developer's other projects (same account or same phone) and the funnel runs behind the account.
-- Staff only. Read only. Contains no investor data, so it is open to every staff role.
create or replace function public.admin_project_review(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  pr public.projects;
  ph text;
  res jsonb;
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  select * into pr from public.projects where id = p_project;
  if not found then raise exception 'project not found'; end if;
  select phone into ph from public.profiles where id = pr.owner_id;

  select jsonb_build_object(
    'project', to_jsonb(pr),
    'docs', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'title', d.title, 'file_name', d.file_name, 'size_bytes', d.size_bytes,
        'mime', d.mime, 'field_key', d.field_key, 'storage_path', d.storage_path, 'verified', d.verified, 'created_at', d.created_at) order by d.created_at)
        from public.project_docs d where d.project_id = pr.id), '[]'::jsonb),
    'owner', (select jsonb_build_object('id', p.id, 'full_name', p.full_name, 'phone', p.phone, 'role', p.role, 'registered_at', p.created_at,
        'email', u.email, 'last_sign_in_at', u.last_sign_in_at, 'providers', u.raw_app_meta_data->'providers')
        from public.profiles p left join auth.users u on u.id = p.id where p.id = pr.owner_id),
    'company', (select to_jsonb(c) from public.companies c where c.id = pr.company_id),
    'company_checks', coalesce((select jsonb_agg(jsonb_build_object('check_key', k.check_key, 'note', k.note, 'checked_at', k.checked_at)) from public.company_checks k where k.company_id = pr.company_id), '[]'::jsonb),
    'related_projects', coalesce((select jsonb_agg(jsonb_build_object('code', o.code, 'title', o.title, 'status', o.status, 'readiness', o.readiness, 'ask_eur', o.ask_eur,
        'gdv_eur', o.gdv_eur, 'created_at', o.created_at, 'same_account', o.owner_id = pr.owner_id, 'owner_name', op.full_name, 'owner_email', ou.email) order by o.created_at)
        from public.projects o join public.profiles op on op.id = o.owner_id left join auth.users ou on ou.id = o.owner_id
        where o.id <> pr.id and (o.owner_id = pr.owner_id or (ph is not null and op.phone = ph))), '[]'::jsonb),
    'funnel', coalesce((select jsonb_agg(jsonb_build_object('created_at', f.created_at, 'completed_at', f.completed_at, 'step', f.step, 'score', f.score,
        'answers', f.answers, 'source', f.source, 'name', f.name, 'phone', f.phone) order by f.created_at)
        from public.funnel_sessions f where f.user_id = pr.owner_id or (ph is not null and f.phone = ph)), '[]'::jsonb)
  ) into res;
  return res;
end $$;
revoke execute on function public.admin_project_review(uuid) from public, anon;
grant execute on function public.admin_project_review(uuid) to authenticated;
