-- Employee = staff (is_staff) without access to investors (is_investor_staff). Additive: no data is changed.
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','expert','employee'), false)
$$;

create or replace function public.is_investor_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','expert'), false)
$$;
revoke execute on function public.is_investor_staff() from public, anon;
grant execute on function public.is_investor_staff() to authenticated;

-- The investor list itself.
drop policy if exists investors_read on public.investors;
create policy investors_read on public.investors for select to authenticated
  using (public.is_investor_staff() or user_id = (select auth.uid()));
drop policy if exists investors_insert on public.investors;
create policy investors_insert on public.investors for insert to authenticated
  with check (public.is_investor_staff());
drop policy if exists investors_update on public.investors;
create policy investors_update on public.investors for update to authenticated
  using (public.is_investor_staff() or user_id = (select auth.uid()))
  with check (public.is_investor_staff() or user_id = (select auth.uid()));
drop policy if exists investors_delete on public.investors;
create policy investors_delete on public.investors for delete to authenticated
  using (public.is_investor_staff());

-- Functions that show or change investors: same body, the staff check becomes the investor-staff check.
do $$
declare f text; def text;
begin
  foreach f in array array['admin_investor_replies','record_investor_reply','set_kyc','match_project','project_deals'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f;
    if def is null then raise exception 'function % not found', f; end if;
    def := regexp_replace(def, '(public\.)?is_staff\(\)', 'public.is_investor_staff()', 'g');
    if def not like '%is_investor_staff%' then raise exception 'function % has no staff check to replace', f; end if;
    execute def;
  end loop;
end $$;
