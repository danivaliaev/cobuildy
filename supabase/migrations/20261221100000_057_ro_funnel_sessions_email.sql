-- ro.funnel_sessions has an explicit column list, so the email column added in 055 never reached it.
-- Same columns as before (order kept), email appended at the end. Additive only.
create or replace view ro.funnel_sessions as
select id, created_at, updated_at, step, answers, source, name, phone, score, matches,
       completed_at, cta_at, user_id, claimed_at,
       email
from public.funnel_sessions;
grant select on ro.funnel_sessions to readonly_api;
