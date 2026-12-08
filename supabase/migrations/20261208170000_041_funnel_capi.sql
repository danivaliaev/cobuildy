-- Server-side Meta events (Conversions API) for the ad funnel: remember when each was sent so a retry never sends it twice.
alter table public.funnel_sessions
  add column if not exists capi_lead_at timestamptz,
  add column if not exists capi_qualified_at timestamptz;
