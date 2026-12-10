-- One place where a funnel session meets an account, so staff see the same name, phone and email in the Ad funnel and in Users.
--
-- A person who left a phone in the funnel and then asked for a sign-in link has a login (auth.users) but no profile until they
-- open the link and finish onboarding, and funnel_sessions.user_id can only point at a profile. Such a person showed in Users
-- without a phone and in the Ad funnel without an email. Three ways to meet, strongest first:
--   1. funnel_sessions.user_id (the person registered and the session was claimed);
--   2. the funnel session id saved in the sign-in request (auth.users.raw_user_meta_data.funnel_sid), written by the sign-in page from now on;
--   3. a guess for older logins: the session was last written within 30 minutes before the login was created (or a minute after),
--      and the email starts with the first name left in the funnel. It is marked as a guess wherever it is shown.
create or replace function public.account_sessions() returns table(user_id uuid, session_id uuid, guessed boolean)
language sql stable security definer set search_path = public as $$
  with exact as (
    select s.user_id as uid, s.id as sid from public.funnel_sessions s where s.user_id is not null
    union
    select au.id, s.id from auth.users au join public.funnel_sessions s on s.id::text = au.raw_user_meta_data->>'funnel_sid'
  ), free as (
    select au.id as uid, au.created_at, au.email from auth.users au where not exists (select 1 from exact e where e.uid = au.id)
  ), guess as (
    select distinct on (s.id) f.uid, s.id as sid
      from free f
      join public.funnel_sessions s on s.user_id is null and s.phone is not null
       and s.id not in (select sid from exact)
       and s.updated_at between f.created_at - interval '30 minutes' and f.created_at + interval '1 minute'
       and nullif(split_part(lower(coalesce(s.name, '')), ' ', 1), '') is not null
       and starts_with(lower(split_part(coalesce(f.email, ''), '@', 1)), split_part(lower(s.name), ' ', 1))
     order by s.id, abs(extract(epoch from f.created_at - s.updated_at))
  )
  select uid, sid, false from exact
  union all
  select uid, sid, true from guess
$$;
revoke all on function public.account_sessions() from public, anon, authenticated;

-- Everyone with a login. Role "unconfirmed" = asked for a sign-in link and never opened it; "pending" = signed in but has not finished onboarding.
create or replace function public.admin_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(u) order by u.created_at desc) from (
    select au.id, au.created_at, coalesce(p.full_name, f.name) as name, au.email, coalesce(p.phone, f.phone) as phone,
           case when p.id is not null then p.role::text when au.email_confirmed_at is null then 'unconfirmed' else 'pending' end as role,
           (select c.name from public.companies c where c.owner_id = au.id order by c.created_at limit 1) as company,
           (select count(*) from public.projects pr where pr.owner_id = au.id) as projects,
           f.entry, f.campaign, f.score, f.cta, f.completed,
           (f.guessed and (p.phone is null or p.full_name is null)) as guessed
      from auth.users au
      left join public.profiles p on p.id = au.id
      left join lateral (
        select s.name, s.phone, coalesce(s.source->>'entry', 'meta') as entry,
               coalesce(nullif(s.source->>'utm_campaign', ''), nullif(s.source->>'utm_source', ''), '(none)') as campaign,
               s.score, s.cta_at is not null as cta, s.completed_at is not null as completed, m.guessed
          from public.account_sessions() m join public.funnel_sessions s on s.id = m.session_id
         where m.user_id = au.id order by s.created_at desc limit 1) f on true
     order by au.created_at desc limit 1000) u), '[]'::jsonb);
end $$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;

-- The funnel report keeps its shape; each lead also gets the email of the account and an account state:
-- yes (has a profile), pending (has a login, not finished) or no. registered now means "yes".
create or replace function public.admin_funnel_report(p_days int default 30, p_entry text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := case when p_days is null or p_days <= 0 then '-infinity'::timestamptz else now() - make_interval(days => p_days) end;
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return jsonb_build_object(
    'steps', (select coalesce(jsonb_agg(c order by k), '[]') from (
        select k, (select count(*) from public.funnel_sessions f where f.created_at >= since and f.step >= k and (p_entry is null or coalesce(f.source->>'entry', 'meta') = p_entry)) as c from generate_series(0, 8) k) x),
    'completed', (select count(*) from public.funnel_sessions where created_at >= since and completed_at is not null and (p_entry is null or coalesce(source->>'entry', 'meta') = p_entry)),
    'cta', (select count(*) from public.funnel_sessions where created_at >= since and cta_at is not null and (p_entry is null or coalesce(source->>'entry', 'meta') = p_entry)),
    'registered', (select count(*) from public.funnel_sessions where created_at >= since and user_id is not null and (p_entry is null or coalesce(source->>'entry', 'meta') = p_entry)),
    'campaigns', (select coalesce(jsonb_agg(to_jsonb(c) order by c.started desc), '[]') from (
        select coalesce(source->>'entry', 'meta') as entry,
               coalesce(nullif(source->>'utm_campaign', ''), nullif(source->>'utm_source', ''), '(none)') as campaign,
               count(*) as started, count(*) filter (where step >= 8) as contacts, count(*) filter (where completed_at is not null) as completed,
               count(*) filter (where user_id is not null) as registered
          from public.funnel_sessions where created_at >= since and (p_entry is null or coalesce(source->>'entry', 'meta') = p_entry) group by 1, 2) c),
    'leads', (with m as materialized (select * from public.account_sessions()) select coalesce(jsonb_agg(to_jsonb(l) order by l.at desc), '[]') from (
        select s.id, s.updated_at as at, s.name, s.phone, s.step, s.score, s.completed_at is not null as completed, s.cta_at is not null as cta,
               (a.pid is not null) as registered, a.email, case when a.pid is not null then 'yes' when a.uid is not null then 'pending' else 'no' end as account,
               coalesce(a.guessed, false) as account_guess,
               s.answers, coalesce(s.source->>'entry', 'meta') as entry,
               coalesce(nullif(s.source->>'utm_campaign', ''), nullif(s.source->>'utm_source', ''), '(none)') as campaign
          from public.funnel_sessions s
          left join lateral (
            select m.user_id as uid, p.id as pid, au.email, m.guessed
              from m left join public.profiles p on p.id = m.user_id left join auth.users au on au.id = m.user_id
             where m.session_id = s.id order by (p.id is not null) desc, m.guessed limit 1) a on true
         where s.created_at >= since and (s.phone is not null or s.step >= 7) and (p_entry is null or coalesce(s.source->>'entry', 'meta') = p_entry)
         order by s.updated_at desc limit 150) l)
  );
end $$;
revoke all on function public.admin_funnel_report(int, text) from public, anon;
grant execute on function public.admin_funnel_report(int, text) to authenticated;
