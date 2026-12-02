-- The staff role without access to investors is called Manager (was Employee). Nobody held the role yet.
alter type public.user_role rename value 'employee' to 'manager';
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','expert','manager'), false)
$$;
