-- ro.funnel_sessions: add phone_at and email_at (appended; existing columns and order unchanged), so the CRM importer can create a lead
-- as soon as the phone is known, without waiting for the funnel to be completed. Additive only.
create or replace view ro.funnel_sessions as
select id, created_at, updated_at, step, answers, source, name, phone, score, matches,
       completed_at, cta_at, user_id, claimed_at,
       email, phone_at, email_at
from public.funnel_sessions;
grant select on ro.funnel_sessions to readonly_api;
