-- Funnel gate (/es/meta-test): the phone is asked first, then an email for the brochure. Additive only.
-- brochure_token identifies the lead in the urgency links of the brochure email (never the session id).
alter table public.funnel_sessions
  add column if not exists email text,
  add column if not exists phone_at timestamptz,
  add column if not exists email_at timestamptz,
  add column if not exists brochure_sent_at timestamptz,
  add column if not exists brochure_token uuid not null default gen_random_uuid(),
  add column if not exists urgency text check (urgency in ('30d', '1_3m', 'later')),
  add column if not exists urgency_at timestamptz;
create unique index if not exists funnel_sessions_brochure_token_idx on public.funnel_sessions (brochure_token);
