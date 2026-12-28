-- Teaser v2, additive schema (already applied to the live project via MCP on 2026-12-28).
alter table public.projects
  add column if not exists teaser_v2 jsonb,
  add column if not exists teaser_schema smallint not null default 1,
  add column if not exists v2_migrated_at timestamptz,
  add column if not exists v2_confirmed_at timestamptz,
  add column if not exists needs_v2 boolean not null default false;

create table if not exists public.teaser_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  version int not null,
  schema_version smallint not null,
  content jsonb not null,
  content_hash text not null,
  approved_by uuid,
  approved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (project_id, version)
);
create index if not exists teaser_versions_project_idx on public.teaser_versions(project_id);
create or replace function public.trg_teaser_versions_immutable() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'teaser_versions is immutable'; end $$;
create trigger teaser_versions_no_change before update or delete on public.teaser_versions
  for each row execute function public.trg_teaser_versions_immutable();
alter table public.teaser_versions enable row level security;
create policy teaser_versions_read on public.teaser_versions for select using (
  (select public.is_staff()) or exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

create table if not exists public.platform_flags (key text primary key, enabled boolean not null default false, updated_at timestamptz not null default now());
alter table public.platform_flags enable row level security;
create policy platform_flags_read on public.platform_flags for select using (true);
insert into public.platform_flags(key, enabled) values ('teaser_v2', false) on conflict do nothing;

create table if not exists public.teaser_v2_rollout (company_id uuid primary key references public.companies(id) on delete cascade, enabled boolean not null default false, note text, updated_at timestamptz not null default now());
alter table public.teaser_v2_rollout enable row level security;
create policy teaser_v2_rollout_read on public.teaser_v2_rollout for select using ((select public.is_staff()));

create or replace function public.teaser_v2_enabled(p_company uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.platform_flags where key = 'teaser_v2'), false)
     and coalesce((select enabled from public.teaser_v2_rollout where company_id = p_company), false);
$$;
revoke all on function public.teaser_v2_enabled(uuid) from public, anon;
grant execute on function public.teaser_v2_enabled(uuid) to authenticated;

update public.projects set needs_v2 = true where status = 'teaser_review';
