-- The Ad funnel lead list showed only the email of a registered account. In the gated funnel the lead gives an email before any account
-- exists (funnel_sessions.email, migration 055), so it showed a dash. Show the account email when there is one, else the one left in the funnel.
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
               (a.pid is not null) as registered, coalesce(a.email, s.email) as email, case when a.pid is not null then 'yes' when a.uid is not null then 'pending' else 'no' end as account,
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
