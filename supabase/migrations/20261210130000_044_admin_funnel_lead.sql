-- One lead in full for staff: every timestamp, the matches the visitor was shown, all the tags of the source, the contact and the account.
-- funnel_sessions is not readable directly, so this is the only way to see these fields.
create or replace function public.admin_funnel_lead(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  select to_jsonb(l) into r from (
    select s.id, s.created_at, s.updated_at, s.completed_at, s.cta_at, s.step, s.score, s.matches, s.source, s.answers, s.name, s.phone,
           a.email, a.user_id, coalesce(a.guessed, false) as account_guess,
           case when a.pid is not null then 'yes' when a.uid is not null then 'pending' else 'no' end as account
      from public.funnel_sessions s
      left join lateral (
        select m.user_id as uid, p.id as pid, m.user_id, au.email, m.guessed
          from public.account_sessions() m left join public.profiles p on p.id = m.user_id left join auth.users au on au.id = m.user_id
         where m.session_id = s.id order by (p.id is not null) desc, m.guessed limit 1) a on true
     where s.id = p_id) l;
  return r;
end $$;
revoke all on function public.admin_funnel_lead(uuid) from public, anon;
grant execute on function public.admin_funnel_lead(uuid) to authenticated;

-- Users also return the id of the funnel session the phone and answers come from, so a row can open the lead.
create or replace function public.admin_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(u) order by u.created_at desc) from (
    select au.id, au.created_at, coalesce(p.full_name, f.name) as name, au.email, coalesce(p.phone, f.phone) as phone,
           case when p.id is not null then p.role::text when au.email_confirmed_at is null then 'unconfirmed' else 'pending' end as role,
           (select c.name from public.companies c where c.owner_id = au.id order by c.created_at limit 1) as company,
           (select count(*) from public.projects pr where pr.owner_id = au.id) as projects,
           f.entry, f.campaign, f.score, f.cta, f.completed, f.id as session_id,
           (f.guessed and (p.phone is null or p.full_name is null)) as guessed
      from auth.users au
      left join public.profiles p on p.id = au.id
      left join lateral (
        select s.id, s.name, s.phone, coalesce(s.source->>'entry', 'meta') as entry,
               coalesce(nullif(s.source->>'utm_campaign', ''), nullif(s.source->>'utm_source', ''), '(none)') as campaign,
               s.score, s.cta_at is not null as cta, s.completed_at is not null as completed, m.guessed
          from public.account_sessions() m join public.funnel_sessions s on s.id = m.session_id
         where m.user_id = au.id order by s.created_at desc limit 1) f on true
     order by au.created_at desc limit 1000) u), '[]'::jsonb);
end $$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
