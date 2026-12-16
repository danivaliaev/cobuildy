-- What each funnel visitor did with the marketing-cookie banner, so the share of visitors who accept can be measured instead of guessed.
--   consent_shown_at : the banner was shown to this visitor (first time)
--   consent          : 'granted' or 'denied' (the latest choice)
--   consent_at       : when that choice was made
--   consent_ms       : milliseconds between showing the banner and the choice (null when the choice was remembered from an earlier visit)
-- Shown but no choice = ignored (the visitor left or kept using the page). A choice with no consent_shown_at was remembered from an earlier visit.
alter table public.funnel_sessions
  add column if not exists consent text check (consent in ('granted', 'denied')),
  add column if not exists consent_shown_at timestamptz,
  add column if not exists consent_at timestamptz,
  add column if not exists consent_ms integer check (consent_ms between 0 and 3600000);

create or replace function public.funnel_consent(p_id uuid, p_event text, p_ms integer default null, p_remembered boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_id is null then raise exception 'missing id'; end if;
  if p_event not in ('shown', 'granted', 'denied') then raise exception 'bad event'; end if;
  if p_ms is not null and p_ms not between 0 and 3600000 then p_ms := null; end if;
  -- the row may not exist yet if this call arrives before the first funnel_save; funnel_save fills in the rest later
  insert into public.funnel_sessions (id, step, source) values (p_id, 0, '{}') on conflict (id) do nothing;
  if p_event = 'shown' then
    update public.funnel_sessions set consent_shown_at = coalesce(consent_shown_at, now()) where id = p_id;
  else
    update public.funnel_sessions set consent = p_event, consent_at = now(), consent_ms = case when p_remembered then null else p_ms end where id = p_id;
  end if;
end $$;
revoke all on function public.funnel_consent(uuid, text, integer, boolean) from public;
grant execute on function public.funnel_consent(uuid, text, integer, boolean) to anon, authenticated;
