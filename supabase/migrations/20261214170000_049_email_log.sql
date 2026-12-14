-- Every service email sent through the send-email edge function is recorded here (additive only).
-- No policies on purpose: only the service role (edge functions) reads or writes this table.
create table if not exists public.email_log (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  template    text not null,
  to_email    text not null,
  lang        text,
  subject     text,
  status      text not null default 'queued',   -- queued | sent | failed
  resend_id   text,
  error       text,
  ref_type    text,                              -- e.g. 'call_booking'
  ref_id      text,
  dedupe_key  text
);
create unique index if not exists email_log_dedupe_uq on public.email_log (dedupe_key) where dedupe_key is not null;
create index if not exists email_log_created_idx on public.email_log (created_at desc);
alter table public.email_log enable row level security;
