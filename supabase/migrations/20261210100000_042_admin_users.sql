-- Registered users for staff, and a reliable link between a registration and the funnel session the person came through.
--
-- Until now a funnel session was linked to an account only by funnel_claim, which needs the session id saved in the browser.
-- A person who confirms the email or signs up in another browser (the Instagram in-app browser, a mail app) lost that id,
-- so the lead list showed "Account: no" for most people who had registered. The link is now also made by the phone number
-- (last nine digits) or, for a full name of two or more words, by the name, and it is repeated for the old records below.

-- The last nine digits of a phone number; null when there are fewer than nine, so "+34 600 223 571" and "600223571" match.
create or replace function public.norm_phone(t text) returns text
language sql immutable as $$
  select case when length(regexp_replace(coalesce(t, ''), '\D', '', 'g')) >= 9 then right(regexp_replace(t, '\D', '', 'g'), 9) end
$$;

-- Links the unclaimed funnel sessions of a developer account: the same phone, or the same full name (two or more words)
-- on a session started up to 14 days before the account or one day after it. Returns how many sessions were linked.
create or replace function public.funnel_link_profile(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare p public.profiles; n int;
begin
  select * into p from public.profiles where id = p_user;
  if p.id is null or p.role <> 'developer' then return 0; end if;
  update public.funnel_sessions f set user_id = p.id, claimed_at = now()
   where f.user_id is null and f.phone is not null
     and ((public.norm_phone(p.phone) is not null and public.norm_phone(f.phone) = public.norm_phone(p.phone))
       or (position(' ' in trim(coalesce(p.full_name, ''))) > 0 and lower(trim(f.name)) = lower(trim(p.full_name))
           and f.created_at >= p.created_at - interval '14 days' and f.created_at <= p.created_at + interval '1 day'));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.funnel_link_profile(uuid) from public, anon, authenticated;

create or replace function public.profiles_link_funnel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.funnel_link_profile(new.id);
  return null;
end $$;
revoke all on function public.profiles_link_funnel() from public, anon, authenticated;

drop trigger if exists profiles_link_funnel on public.profiles;
create trigger profiles_link_funnel after insert or update of phone, full_name, role on public.profiles
  for each row execute function public.profiles_link_funnel();

-- funnel_claim keeps taking the session the browser remembers, and now also the person's other sessions.
create or replace function public.funnel_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.funnel_sessions;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  update public.funnel_sessions set user_id = auth.uid(), claimed_at = now() where id = p_id and user_id is null;
  select * into s from public.funnel_sessions where id = p_id and user_id = auth.uid();
  if s.id is null then return null; end if;
  if s.phone is not null then update public.profiles set phone = coalesce(phone, s.phone) where id = auth.uid(); end if;
  perform public.funnel_link_profile(auth.uid());
  return jsonb_build_object('answers', s.answers, 'name', s.name, 'phone', s.phone, 'score', s.score);
end $$;

-- The records that are already there.
select public.funnel_link_profile(id) from public.profiles where role = 'developer';

-- Everyone who has an account, newest first. A person who registered but has not finished onboarding has no profile yet
-- and shows with the role "pending". The funnel columns come from the session the person registered through.
create or replace function public.admin_users() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'staff only'; end if;
  return coalesce((select jsonb_agg(to_jsonb(u) order by u.created_at desc) from (
    select au.id, au.created_at, p.full_name as name, au.email, coalesce(p.phone, f.phone) as phone,
           coalesce(p.role::text, 'pending') as role,
           (select c.name from public.companies c where c.owner_id = au.id order by c.created_at limit 1) as company,
           (select count(*) from public.projects pr where pr.owner_id = au.id) as projects,
           f.entry, f.campaign, f.score, f.cta, f.completed
      from auth.users au
      left join public.profiles p on p.id = au.id
      left join lateral (
        select s.phone, coalesce(s.source->>'entry', 'meta') as entry,
               coalesce(nullif(s.source->>'utm_campaign', ''), nullif(s.source->>'utm_source', ''), '(none)') as campaign,
               s.score, s.cta_at is not null as cta, s.completed_at is not null as completed
          from public.funnel_sessions s where s.user_id = au.id order by s.created_at desc limit 1) f on true
     order by au.created_at desc limit 1000) u), '[]'::jsonb);
end $$;
revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
